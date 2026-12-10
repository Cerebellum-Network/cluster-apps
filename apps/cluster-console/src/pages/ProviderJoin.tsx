import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Alert, Button, TextField } from '@mui/material';
import { useWalletConnect } from '@cef-ai/wallet-react';
import { ApiPromise, WsProvider } from '@polkadot/api';

import { ApiError } from '~/api/client';
import { joinApi, type IssuedCode, type ProviderInvite } from '~/api/join';
import { normalizeKey } from '~/api/signIn';
import { ChainError, submit } from '~/chain/extrinsic';
import { Facts, Mono, PageHeader, Panel, Pill, type Tone } from '~/components/ui';
import { config } from '~/config';
import { ago, shortKey, time } from '~/format';
import { useSession } from '~/session/SessionProvider';

import { joinSteps, managerAdds, nodeKeyOf, nodeParams, type Step, type StepId, type StepState } from './joinModel';

/**
 * A test page for the provider's way into the cluster (T30), without design:
 * the onboarding screens are still being agreed. Every button calls the real
 * console backend, and both signatures go from the SSCP wallet straight to the
 * chain. Reached by the invite link (`/provider/join?invite=<token>`); not in
 * the menu.
 */

const STATE_PILL: Record<StepState, [Tone, string]> = {
  todo: ['neutral', 'Later'],
  now: ['primary', 'Your move'],
  waiting: ['warning', 'Waiting'],
  done: ['success', 'Done'],
  failed: ['danger', 'To fix'],
  ended: ['neutral', 'Stopped'],
};

const CERE = 10_000_000_000n;
const cere = (planck: bigint) => (Number(planck) / Number(CERE)).toFixed(4) + ' CERE';
const message = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : e instanceof Error ? e.message : String(e);

/** The chain the wallet signs for, connected once for the page. */
function useChain() {
  const [api, setApi] = useState<ApiPromise | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const provider = new WsProvider(config.chainUrl, 2500);
    ApiPromise.create({ provider, noInitWarn: true, throwOnConnect: true })
      .then((a) => (live ? setApi(a) : void a.disconnect()))
      .catch((e: unknown) => live && setError(`Cannot reach the blockchain at ${config.chainUrl}: ${message(e)}`));
    return () => {
      live = false;
      void provider.disconnect().catch(() => {});
    };
  }, []);
  return { api, error };
}

export function ProviderJoin() {
  const { api: consoleApi, info } = useSession();
  const join = useMemo(() => joinApi(consoleApi), [consoleApi]);
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('invite') ?? '');
  const [inv, setInv] = useState<ProviderInvite | null | undefined>(undefined);
  const [readError, setReadError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [busy, setBusy] = useState<StepId | null>(null);
  const [errors, setErrors] = useState<Partial<Record<StepId, string>>>({});
  const [blocks, setBlocks] = useState<Partial<Record<StepId, string>>>({});
  const [balance, setBalance] = useState<{ free: bigint; frozen: bigint } | null>(null);
  const chain = useChain();
  const wallet = useWalletConnect({
    appId: config.appId,
    appName: config.appName,
    walletOrigin: config.walletOrigin,
    transport: config.walletTransport,
  });
  const account = info?.account ? normalizeKey(info.account) : '';
  const walletKey = wallet.wallet ? normalizeKey(wallet.wallet.publicKeyHex) : null;
  const sameWallet = walletKey === account;

  const read = useCallback(async () => {
    try {
      setInv(await join.mine());
      setReadError(null);
    } catch (e) {
      setReadError(message(e));
    }
  }, [join]);
  const tick = useRef(read);
  tick.current = read;
  useEffect(() => {
    void tick.current();
    const t = setInterval(() => void tick.current(), 3000);
    return () => clearInterval(t);
  }, []);

  // The wallet's balance on the chain: the fee stipend shows up here.
  useEffect(() => {
    if (!chain.api || !account) return;
    let unsub: (() => void) | null = null;
    let live = true;
    void chain.api.query.system
      .account('0x' + account, (a: unknown) => {
        const d = (a as { data: { free: { toBigInt(): bigint }; frozen: { toBigInt(): bigint } } }).data;
        setBalance({ free: d.free.toBigInt(), frozen: d.frozen.toBigInt() });
      })
      .then((u) => (live ? (unsub = u as unknown as () => void) : (u as unknown as () => void)()));
    return () => {
      live = false;
      unsub?.();
    };
  }, [chain.api, account]);

  const act = useCallback(
    async (id: StepId, run: () => Promise<unknown>) => {
      setBusy(id);
      setErrors((e) => ({ ...e, [id]: undefined }));
      setBlocks((b) => ({ ...b, [id]: undefined }));
      try {
        const out = await run();
        if (out && typeof out === 'object' && 'block' in out) setBlocks((b) => ({ ...b, [id]: String(out.block) }));
        await read();
      } catch (e) {
        setErrors((x) => ({
          ...x,
          [id]: e instanceof ChainError && e.pallet ? `${e.pallet}: ${e.message}` : message(e),
        }));
      } finally {
        setBusy(null);
      }
    },
    [read],
  );

  const sign = useCallback(
    (id: 'sign1' | 'sign2', what: string) =>
      act(id, async () => {
        if (!chain.api) throw new Error('Not connected to the blockchain yet.');
        if (!wallet.wallet) throw new Error('Connect the wallet first.');
        if (!sameWallet) throw new Error('The connected wallet is not the one signed in to the console.');
        const key = nodeKeyOf(inv ?? null);
        if (!key) throw new Error('No node key: the machine has not reported.');
        const tx =
          id === 'sign1'
            ? (() => {
                const p = nodeParams(inv?.machine?.report);
                if (p.error !== null) throw new Error(p.error);
                return chain.api!.tx.ddcNodes.createNode(key, p.params);
              })()
            : chain.api.tx.ddcClusters.joinCluster('0x' + (inv?.cluster.id ?? '').replace(/^0x/, ''), key);
        return submit(chain.api, tx, account, wallet.wallet.signer, what);
      }),
    [act, chain.api, wallet.wallet, sameWallet, inv, account],
  );

  if (inv === undefined && !readError) return <PageHeader title="Join the cluster (test)" subtitle="Reading…" />;
  const steps = joinSteps(inv ?? null);
  const at = (id: StepId) => steps.find((s) => s.id === id)!;
  const has = (id: StepId) => steps.some((s) => s.id === id);
  const can = (id: StepId) => has(id) && ['now', 'failed'].includes(at(id).state) && busy === null;
  const al = inv?.allowlist;
  const clusterId = inv ? '0x' + inv.cluster.id.replace(/^0x/, '') : '';
  const clusterName = inv?.cluster.name || clusterId;

  return (
    <>
      <PageHeader
        title="Join the cluster (test)"
        subtitle={`A test page for the T30 join, without design. Each button calls the real console backend; ${managerAdds(inv ?? null) ? 'your one signature goes' : 'both signatures go'} from your wallet to the chain.`}
      />
      <Stack spacing={2} sx={{ maxWidth: 900 }}>
        {readError && <Alert severity="error">Cannot read your invite: {readError}</Alert>}
        {chain.error && <Alert severity="error">{chain.error}</Alert>}
        {inv?.status === 'revoked' && (
          <Alert severity="warning">
            The cluster revoked this invite {time(inv.revoked_at)}.{' '}
            {al?.reclaimed_at
              ? `The deposit went back to the cluster ${time(al.reclaimed_at)}.`
              : al?.reclaim_note
                ? `Deposit going back: ${al.reclaim_note}`
                : ''}
          </Alert>
        )}

        <Panel title="You">
          <Facts
            items={[
              ['Signed in as', <Mono key="a">{account}</Mono>],
              [
                'Wallet',
                walletKey ? (
                  sameWallet ? (
                    <Pill tone="success" key="w">
                      connected, same account
                    </Pill>
                  ) : (
                    <Pill tone="danger" key="w">
                      connected as {shortKey(walletKey)}: not the account signed in
                    </Pill>
                  )
                ) : (
                  <Button
                    key="w"
                    size="small"
                    variant="outlined"
                    onClick={() => void wallet.connect()}
                    disabled={wallet.status === 'connecting'}
                  >
                    {wallet.status === 'resuming' ? 'Resuming the wallet…' : 'Connect the wallet to sign'}
                  </Button>
                ),
              ],
              ['Blockchain', chain.api ? config.chainUrl : chain.error ? 'not reachable' : 'connecting…'],
              ['Balance', balance ? `${cere(balance.free)} (${cere(balance.frozen)} locked)` : '–'],
            ]}
          />
        </Panel>

        <StepPanel step={at('invite')} error={errors.invite}>
          {inv ? (
            <Facts
              items={[
                ['Invite', `${inv.id} · ${inv.status}`],
                ['Cluster', inv.cluster.name ? `${inv.cluster.name} · ${clusterId}` : clusterId],
                ['Accepted', time(inv.claimed_at)],
              ]}
            />
          ) : (
            <Stack direction="row" spacing={1}>
              <TextField
                size="small"
                label="Invite token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                sx={{ flex: 1 }}
              />
              <Button
                variant="contained"
                disabled={!can('invite') || !token}
                onClick={() => void act('invite', () => join.claim(token.trim()))}
              >
                Accept
              </Button>
            </Stack>
          )}
        </StepPanel>

        <StepPanel step={at('code')} error={errors.code}>
          {issued && (
            <Facts
              items={[
                ['Join code', <Mono key="c">{issued.code}</Mono>],
                ['Valid until', time(issued.expires_at)],
                ['Backend', <Mono key="b">{config.consoleBackendUrl}</Mono>],
              ]}
            />
          )}
          {inv?.join_code && (
            <Typography sx={{ fontSize: 13 }}>
              Code {inv.join_code.status}, issued {time(inv.join_code.issued_at)}
              {inv.join_code.node_key ? `, used by node ${shortKey(inv.join_code.node_key)}` : ''}. The code is shown
              once: a new one replaces it.
            </Typography>
          )}
          <Button
            variant={at('code').state === 'now' ? 'contained' : 'outlined'}
            size="small"
            sx={{ mt: 1 }}
            disabled={busy !== null || !inv || inv.status === 'revoked' || !!inv.machine}
            onClick={() => void act('code', async () => setIssued(await join.issueCode()))}
          >
            {inv?.join_code ? 'Get a new code' : 'Get a join code'}
          </Button>
        </StepPanel>

        <StepPanel step={at('machine')}>
          {inv?.machine ? (
            <Facts
              items={[
                ['Node key', <Mono key="k">{inv.machine.node_key}</Mono>],
                ['Address', `${inv.machine.report.host ?? '–'} · ${JSON.stringify(inv.machine.report.ports ?? {})}`],
                ['Mode', `${inv.machine.report.mode}, installer ${inv.machine.report.installer}`],
                [
                  'Hardware',
                  inv.machine.report.hardware
                    ? `${inv.machine.report.hardware.cpus} CPUs, ${Math.round(inv.machine.report.hardware.memory_mb / 1024)} GB memory, ${inv.machine.report.hardware.disk_free_gb} GB free`
                    : '–',
                ],
                [
                  'Last report',
                  `${ago(inv.machine.last_report_at)} (${inv.machine.reports} reports) · ${inv.machine.online ? 'online' : 'offline'}`,
                ],
                ...(inv.machine.report.problems?.length
                  ? ([['Problems', inv.machine.report.problems.join('; ')]] as [string, ReactNode][])
                  : []),
              ]}
            />
          ) : (
            <Typography sx={{ fontSize: 13 }}>
              Run the installer on the machine with the join code. This page updates by itself.
            </Typography>
          )}
        </StepPanel>

        <StepPanel step={at('checks')} error={errors.checks}>
          {inv?.checks && (
            <Box component="ul" sx={{ m: 0, pl: 2, fontSize: 13 }}>
              {inv.checks.results.map((r) => (
                <li key={r.name}>
                  <b>{r.name}</b> · {r.status} · {r.detail} ({r.ms} ms)
                </li>
              ))}
            </Box>
          )}
          <Button
            size="small"
            variant="contained"
            sx={{ mt: 1 }}
            disabled={!can('checks') && !(inv?.machine && busy === null && at('checks').state === 'done')}
            onClick={() => void act('checks', () => join.runChecks())}
          >
            {inv?.checks ? 'Run the checks again' : 'Run the checks'}
          </Button>
        </StepPanel>

        <StepPanel step={at('ask')} error={errors.ask}>
          {al && (
            <Facts
              items={[
                ['Allowlist', `${al.state}${al.reason ? ` (${al.reason})` : ''} · asked ${al.requests}×`],
                ['Note', al.note || '–'],
                ...(al.join_by ? ([['Join by', time(al.join_by)]] as [string, ReactNode][]) : []),
              ]}
            />
          )}
          <Button
            size="small"
            variant="contained"
            sx={{ mt: 1 }}
            disabled={!can('ask')}
            onClick={() => void act('ask', () => join.askToJoin())}
          >
            {al ? 'Ask again' : 'Ask to join'}
          </Button>
        </StepPanel>

        <StepPanel step={at('sign1')} error={errors.sign1} block={blocks.sign1}>
          <Typography sx={{ fontSize: 13 }}>
            Registers node {shortKey(inv?.machine?.node_key)} at the address the machine reported, as yours. Your wallet
            asks you to confirm; the fee comes from what the cluster sent.
          </Typography>
          <Button
            size="small"
            variant="contained"
            sx={{ mt: 1 }}
            disabled={!can('sign1') || !walletKey || !chain.api}
            onClick={() => void sign('sign1', 'Register your node on the blockchain (create_node)')}
          >
            Sign: register the node
          </Button>
        </StepPanel>

        <StepPanel step={at('deposit')}>
          <Facts
            items={[
              ['Stage on the chain', inv?.join ? `${inv.join.stage} since block ${inv.join.since}` : '–'],
              ['Deposit held by', inv?.join?.stash ? <Mono key="s">{inv.join.stash}</Mono> : '–'],
            ]}
          />
        </StepPanel>

        {has('sign2') && (
          <StepPanel step={at('sign2')} error={errors.sign2} block={blocks.sign2}>
            <Button
              size="small"
              variant="contained"
              disabled={!can('sign2') || !walletKey || !chain.api}
              onClick={() => void sign('sign2', 'Join the cluster (join_cluster)')}
            >
              Sign: join the cluster
            </Button>
          </StepPanel>
        )}
        {inv?.join?.stage === 'joined' && inv.status !== 'revoked' && (
          <Alert severity="success">
            Node {shortKey(inv.machine?.node_key)} is a member of {clusterName}.
          </Alert>
        )}
      </Stack>
    </>
  );
}

function StepPanel({
  step,
  error,
  block,
  children,
}: {
  step: Step;
  error?: string;
  block?: string;
  children?: ReactNode;
}) {
  const [tone, words] = STATE_PILL[step.state];
  return (
    <Panel
      title={step.title}
      actions={
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
            {step.who === 'you' ? 'You' : step.who === 'machine' ? 'Machine' : 'Cluster'}
          </Typography>
          <Pill tone={tone}>{words}</Pill>
        </Stack>
      }
    >
      <Stack spacing={1}>
        {children}
        {block && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>In block {block}</Typography>}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
    </Panel>
  );
}
