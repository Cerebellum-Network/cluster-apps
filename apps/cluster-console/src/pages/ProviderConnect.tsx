import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Logo, Stack, Typography } from '@cluster-apps/ui';
import { Alert, Button, CircularProgress, Link } from '@mui/material';
import { useWalletConnect } from '@cef-ai/wallet-react';

import { ApiError } from '~/api/client';
import { joinApi, type IssuedCode, type ProviderInvite } from '~/api/join';
import { normalizeKey } from '~/api/signIn';
import { ChainError, submit } from '~/chain/extrinsic';
import { CERE, cereWords, nodeDeposit, registeredBy, useChain } from '~/chain/useChain';
import { color, hairline, mono, text } from '~/components/ui';
import { config } from '~/config';
import { shortKey } from '~/format';
import { PROVIDER_HOME } from '~/session/role';
import { useSession } from '~/session/SessionProvider';

import {
  checksDue,
  clusterName,
  connectView,
  installCommand,
  mayBeStarting,
  type Row,
  type StepState,
} from './connectModel';
import { nodeKeyOf, nodeParams } from './joinModel';

/**
 * Connect a machine (T30): one page, three steps, outside the console's
 * shell. Reached by a manager's invite link (`?invite=<token>`), or from My
 * nodes for the provider's next machine (`?new=1`: the page takes the invite
 * itself). The provider runs one command on the machine, the page checks it
 * from outside, then "Start earning": the cluster covers the fees and the
 * deposit, the provider's wallet confirms the registration once, and the
 * cluster adds the node.
 */

/** Spendable CERE that covers registering: the cluster's fee stipend has arrived. */
const FEES = CERE / 10n;
/** How often the page reads the invite. */
const READ_EVERY = 3000;

const message = (e: unknown) =>
  e instanceof ChainError && e.pallet
    ? `The blockchain refused it: ${e.pallet}.`
    : e instanceof ApiError
      ? e.message
      : e instanceof Error
        ? e.message
        : String(e);

/** The code shown once, kept for this tab so a reload still shows the command. */
const codeStore = {
  key: (invite: string) => `cluster-console:join-code:${invite}`,
  get(invite: string): IssuedCode | null {
    try {
      const c = JSON.parse(sessionStorage.getItem(this.key(invite)) ?? 'null') as IssuedCode | null;
      return c && new Date(c.expires_at).getTime() > Date.now() ? c : null;
    } catch {
      return null;
    }
  },
  set(c: IssuedCode) {
    sessionStorage.setItem(this.key(c.invite_id), JSON.stringify(c));
  },
};

export function ProviderConnect() {
  const { api: consoleApi, info } = useSession();
  const join = useMemo(() => joinApi(consoleApi), [consoleApi]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const account = info?.account ? normalizeKey(info.account) : '';

  const [inv, setInv] = useState<ProviderInvite | null | undefined>(undefined);
  // Taking the link (or the next machine's invite) comes before the first read.
  const [opening, setOpening] = useState(true);
  const [another, setAnother] = useState(false); // the wallet already has a node in: "Connect another machine"
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<IssuedCode | null>(null);
  const [checking, setChecking] = useState(false);
  const [started, setStarted] = useState(false);
  const [signing, setSigning] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [deposit, setDeposit] = useState<bigint | null>(null);
  const chain = useChain();
  const wallet = useWalletConnect({
    appId: config.appId,
    appName: config.appName,
    walletOrigin: config.walletOrigin,
    transport: config.walletTransport,
  });

  // Once: take a manager's link, or the invite for the next machine.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const token = params.get('invite');
    const fresh = params.get('new') === '1';
    void (async () => {
      try {
        if (token) await join.claim(token.trim());
        else if (fresh) {
          try {
            await join.another();
          } catch (e) {
            // A machine already joining is the one to finish; anything else is said.
            if (!(e instanceof ApiError && e.code === 'wallet_has_invite')) throw e;
          }
        }
        if (token || fresh) setParams({}, { replace: true });
      } catch (e) {
        setFatal(
          e instanceof ApiError && e.code === 'machine_limit'
            ? 'You have as many machines in this cluster as a provider may have.'
            : e instanceof ApiError && e.code === 'invite_used'
              ? 'This invite link was already used by another wallet.'
              : e instanceof ApiError && (e.code === 'invite_expired' || e.code === 'invite_revoked')
                ? 'This invite link no longer works. Ask the cluster’s team for a new one.'
                : message(e),
        );
      } finally {
        setOpening(false);
      }
    })();
  }, [join, params, setParams]);

  const read = useCallback(async () => {
    try {
      const [mine, all] = await Promise.all([join.mine(), join.mineAll().catch(() => null)]);
      setInv(mine);
      if (all && mine) setAnother(all.invites.some((i) => i.id !== mine.id && i.join?.stage === 'joined'));
      setError(null);
    } catch (e) {
      // The session ended: back to sign-in, which returns here.
      if (e instanceof ApiError && e.isUnauthorized) window.dispatchEvent(new Event('cluster-console:session-expired'));
      else setError(`Cannot read your machine: ${message(e)}`);
    }
  }, [join]);
  const tick = useRef(read);
  tick.current = read;
  useEffect(() => {
    if (opening) return;
    void tick.current();
    const t = setInterval(() => void tick.current(), READ_EVERY);
    return () => clearInterval(t);
  }, [opening]);

  // The wallet's balance on the chain: the cluster's fees show up here.
  useEffect(() => {
    if (!chain.api || !account) return;
    let unsub: (() => void) | null = null;
    let live = true;
    void chain.api.query.system
      .account('0x' + account, (a: unknown) => {
        const d = (a as { data: { free: { toBigInt(): bigint }; frozen: { toBigInt(): bigint } } }).data;
        setBalance(d.free.toBigInt() - d.frozen.toBigInt());
      })
      .then((u) => (live ? (unsub = u as unknown as () => void) : (u as unknown as () => void)()));
    return () => {
      live = false;
      unsub?.();
    };
  }, [chain.api, account]);

  const clusterId = inv?.cluster.id;
  useEffect(() => {
    if (!chain.api || !clusterId) return;
    void nodeDeposit(chain.api, clusterId)
      .then(setDeposit)
      .catch(() => setDeposit(null));
  }, [chain.api, clusterId]);

  const stage = inv?.join?.stage ?? 'none';
  // Signing stays "under way" until the backend reads the node from the finalized chain.
  const inFlight = signing || (sentAt !== null && stage === 'none' && Date.now() - sentAt < 180_000);
  // The page reads every READ_EVERY, so this is fresh enough for a 20 s recheck.
  const now = Date.now();
  const view = connectView(inv ?? null, {
    feesReady: balance !== null && balance >= FEES,
    checking,
    signing: inFlight,
    starting: mayBeStarting(inv, now),
    deposit: deposit !== null ? cereWords(deposit) : undefined,
  });

  // The join code: one per machine, kept for the tab.
  const inviteId = inv?.id;
  const needsCode = !!inv && inv.status === 'claimed' && !inv.machine && view.phase === 'setup';
  useEffect(() => {
    if (!inviteId) return;
    const kept = codeStore.get(inviteId);
    if (kept) setCode(kept);
  }, [inviteId]);
  const newCode = useCallback(async () => {
    try {
      const c = await join.issueCode();
      codeStore.set(c);
      setCode(c);
    } catch (e) {
      setError(`Cannot make a join code: ${message(e)}`);
    }
  }, [join]);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!needsCode || !inviteId || asked.current === inviteId || codeStore.get(inviteId)) return;
    asked.current = inviteId;
    void newCode();
  }, [needsCode, inviteId, newCode]);

  // The checks: once the machine reports, and again when it reports after a failed run.
  const runChecks = useCallback(async () => {
    setChecking(true);
    try {
      await join.runChecks();
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'checks_too_soon')) setError(`Cannot check the machine: ${message(e)}`);
    } finally {
      setChecking(false);
      await read();
    }
  }, [join, read]);
  const m = inv?.machine;
  const due = view.phase === 'setup' && checksDue(inv, now);
  const starting = view.phase === 'setup' && mayBeStarting(inv, now);
  const checkedFor = useRef<string | null>(null);
  useEffect(() => {
    const at = m ? `${m.node_key}@${m.last_report_at}@${inv?.checks?.checked_at ?? ''}` : null;
    if (!due || checking || !at || checkedFor.current === at) return;
    checkedFor.current = at;
    void runChecks();
  }, [due, checking, m, inv?.checks?.checked_at, runChecks]);

  // Every check passed: ask the cluster for the fees now, so the wallet need not wait later.
  const askedToJoin = useRef<string | null>(null);
  useEffect(() => {
    if (!inviteId || !view.checksPassed || inv?.allowlist || stage !== 'none' || askedToJoin.current === inviteId)
      return;
    askedToJoin.current = inviteId;
    join
      .askToJoin()
      .then(() => read())
      .catch((e: unknown) => setError(`Cannot reserve the place: ${message(e)}`));
  }, [inviteId, view.checksPassed, inv?.allowlist, stage, join, read]);

  // The one confirmation: register the node as the wallet's (create_node), or with join_cluster, join.
  const walletKey = wallet.wallet ? normalizeKey(wallet.wallet.publicKeyHex) : null;
  const confirm = useCallback(async () => {
    setError(null);
    if (!chain.api) return setError('Not connected to the blockchain yet.');
    const w = wallet.wallet;
    if (!w) {
      await wallet.connect();
      return; // the effect below signs once the wallet is connected
    }
    if (normalizeKey(w.publicKeyHex) !== account)
      return setError(`Your wallet is signed in as ${shortKey(w.publicKeyHex)}, not the account of this console.`);
    const key = nodeKeyOf(inv ?? null);
    if (!key || !inv?.machine) return setError('The machine has not reported yet.');
    setSigning(true);
    try {
      if (view.confirm === 'register') {
        const owner = await registeredBy(chain.api, inv.machine.node_key);
        if (owner === account) {
          setSentAt(Date.now()); // already on the chain: wait for the backend to read it
          return;
        }
        if (owner) throw new Error('Another account already registered a node with this key.');
        const p = nodeParams(inv.machine.report);
        if (p.error !== null) throw new Error(p.error);
        await submit(
          chain.api,
          chain.api.tx.ddcNodes.createNode(key, p.params),
          account,
          w.signer,
          `Register ${view.name} as yours`,
        );
      } else {
        await submit(
          chain.api,
          chain.api.tx.ddcClusters.joinCluster('0x' + inv.cluster.id.replace(/^0x/, ''), key),
          account,
          w.signer,
          `Join ${clusterName(inv)} with ${view.name}`,
        );
      }
      setSentAt(Date.now());
    } catch (e) {
      setError(message(e));
    } finally {
      setSigning(false);
      await read();
    }
  }, [chain.api, wallet, account, inv, view.confirm, view.name, read]);

  // After "Start earning": confirm as soon as the fees are there and the wallet is connected.
  const autoAt = useRef<string | null>(null);
  useEffect(() => {
    if (!started || !view.confirm || inFlight || !walletKey || !inviteId) return;
    const at = `${inviteId}:${view.confirm}`;
    if (autoAt.current === at) return;
    autoAt.current = at;
    void confirm();
  }, [started, view.confirm, inFlight, walletKey, inviteId, confirm]);

  const start = () => {
    setStarted(true);
    if (!wallet.wallet) void wallet.connect();
  };

  const title = another ? 'Connect another machine' : 'Connect your machine';
  const lede = another
    ? 'Run one command on the new machine, then start earning. Same account, no new sign-in.'
    : 'Run one command on the machine, then start earning. About fifteen minutes.';

  let main: ReactNode;
  if (fatal) main = <Ended title="This link cannot be used" body={fatal} />;
  else if (inv === undefined) main = <Spinner label="Reading…" />;
  else if (inv === null)
    main = (
      <Ended
        title="No machine to connect"
        body="Your first machine comes with an invite link from the cluster’s team. Open the link they sent you."
      />
    );
  else if (view.phase === 'ended')
    main = (
      <Ended
        title={`The cluster removed ${view.name}`}
        body={
          inv.status === 'expired'
            ? 'The invite expired before it was used.'
            : `It is no longer in the cluster. ${
                inv.allowlist?.reclaimed_at
                  ? 'Its deposit went back to the cluster.'
                  : inv.allowlist?.reclaim_note
                    ? `Its deposit is going back to the cluster: ${inv.allowlist.reclaim_note}.`
                    : ''
              }`
        }
      />
    );
  else if (view.phase === 'setup')
    main = (
      <>
        <Typography component="h2" sx={text.title}>
          Set up a node
        </Typography>
        <Typography sx={{ ...text.body, color: color.textSecondary, mt: 0.75 }}>
          Run this on the machine, over SSH or on the machine itself.
        </Typography>
        {inv.machine ? (
          <Typography sx={{ ...text.secondary, mt: 1.5 }}>
            The machine reported with its code. If it stops, run the same command again: it keeps its key.
          </Typography>
        ) : (
          <CommandBox
            command={
              code ? installCommand(config.installCommand, code.code, config.consoleBackendUrl, inv.cluster.id) : null
            }
            expires={code?.expires_at}
            onNewCode={() => void newCode()}
          />
        )}
        {starting && (
          <Typography sx={{ ...text.secondary, mt: 1.5 }}>
            A new node connects to the blockchain before it opens its ports, which can take a few minutes. This page
            checks again every 20 seconds.
          </Typography>
        )}
        <Checklist rows={view.setup} />
        {inv.checks && !inv.checks.passed && !checking && (
          <Button variant="outlined" sx={{ mt: 2 }} onClick={() => void runChecks()}>
            Check again
          </Button>
        )}
      </>
    );
  else if (view.phase === 'earn')
    main = (
      <>
        {!started && stage === 'none' && !inFlight ? (
          <>
            <Passed name={view.name} />
            <Typography component="h2" sx={text.title}>
              Start earning
            </Typography>
            <Typography sx={{ ...text.body, color: color.textSecondary, mt: 0.75 }}>
              {cap(view.name)} needs a deposit{deposit !== null ? ` of ${cereWords(deposit)}` : ''} to join the cluster,
              and the cluster puts it down for you, with the fees. It costs you nothing.
            </Typography>
            <Button variant="contained" size="large" sx={{ mt: 2 }} onClick={start}>
              Start earning
            </Button>
            <Typography sx={{ ...text.caption, mt: 1 }}>
              Your wallet asks you to confirm once, to register {view.name} as yours.
            </Typography>
          </>
        ) : (
          <>
            <Typography component="h2" sx={text.title}>
              Start earning
            </Typography>
            <Checklist
              rows={view.earn}
              action={(r) =>
                r.state === 'act' ? (
                  <Button size="small" variant="contained" onClick={() => void confirm()}>
                    {walletKey ? 'Confirm in your wallet' : 'Open your wallet'}
                  </Button>
                ) : null
              }
            />
          </>
        )}
      </>
    );
  else
    main = (
      <Box
        sx={{ border: `1px solid ${color.success}33`, backgroundColor: color.successTint, borderRadius: '12px', p: 3 }}
      >
        <Typography component="h2" sx={text.title}>
          {cap(view.name)} is in the cluster
        </Typography>
        <Typography sx={{ ...text.body, color: color.textSecondary, mt: 1, maxWidth: 520 }}>
          It is a member of {clusterName(inv)} from now on, with the deposit the cluster put down. It shows under My
          nodes with its reports.
        </Typography>
        <Button variant="contained" sx={{ mt: 2 }} onClick={() => navigate(PROVIDER_HOME)}>
          Open My nodes
        </Button>
      </Box>
    );

  return (
    <Box sx={{ minHeight: '100vh', backgroundColor: color.page }}>
      <Box
        component="header"
        sx={{
          height: 56,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          backgroundColor: color.surface,
          borderBottom: hairline,
        }}
      >
        <Logo>
          <Typography sx={{ fontSize: 15, fontWeight: 700, lineHeight: 1.15 }}>Cluster Console</Typography>
          <Typography sx={{ fontSize: 12, color: color.textTertiary, lineHeight: 1.2 }}>
            {inv ? clusterName(inv) : 'Powered by Cere Network'}
          </Typography>
        </Logo>
        <Stack direction="row" spacing={2} alignItems="center">
          <Typography sx={{ ...text.secondary, fontFamily: mono }}>{shortKey(account)}</Typography>
          <Link component={RouterLink} to={PROVIDER_HOME} underline="hover" sx={{ fontSize: 13, fontWeight: 600 }}>
            Back to the console
          </Link>
        </Stack>
      </Box>
      <Box sx={{ maxWidth: 760, mx: 'auto', px: 3, py: 5 }}>
        <Typography component="h1" sx={{ fontSize: 28, lineHeight: '34px', fontWeight: 700 }}>
          {title}
        </Typography>
        <Typography sx={{ ...text.body, color: color.textSecondary, mt: 0.75 }}>{lede}</Typography>
        <Steps states={view.steps} />
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {chain.error && view.phase === 'earn' && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {chain.error}
          </Alert>
        )}
        <Box
          component="section"
          sx={{ backgroundColor: color.surface, border: hairline, borderRadius: '16px', p: '22px 24px' }}
        >
          {main}
        </Box>
      </Box>
    </Box>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const STEPS = ['Set up a node', 'Sign in', 'Start earning'];

/** The three steps, in a row; the current one in the primary colour. */
function Steps({ states }: { states: StepState[] }) {
  return (
    <Box component="ol" aria-label="Steps" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 0, m: '24px 0' }}>
      {STEPS.map((label, i) => {
        const s = states[i];
        return (
          <Box
            component="li"
            key={label}
            aria-current={s === 'now' ? 'step' : undefined}
            sx={{ display: 'flex', alignItems: 'center', gap: 1, listStyle: 'none' }}
          >
            {i > 0 && (
              <Box
                aria-hidden
                sx={{ width: 48, height: 2, backgroundColor: s === 'later' ? color.border : color.success }}
              />
            )}
            <Box
              aria-hidden
              sx={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                fontSize: 12,
                fontWeight: 700,
                color: s === 'later' ? color.textSecondary : '#fff',
                backgroundColor: s === 'done' ? color.success : s === 'now' ? color.primary : color.neutralFill,
              }}
            >
              {s === 'done' ? '✓' : i + 1}
            </Box>
            <Typography
              sx={{
                fontSize: 13,
                fontWeight: 600,
                color: s === 'now' ? color.primaryDark : s === 'done' ? color.text : color.textSecondary,
              }}
            >
              {label}
              <Box component="span" sx={{ position: 'absolute', left: -9999 }}>
                {s === 'done' ? ' (done)' : s === 'now' ? ' (current)' : ''}
              </Box>
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

/** The command on a dark strip, with Copy; null while the code is being made. */
function CommandBox({
  command,
  expires,
  onNewCode,
}: {
  command: string | null;
  expires?: string;
  onNewCode: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Box sx={{ mt: 2 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'stretch',
          borderRadius: '10px',
          overflow: 'hidden',
          backgroundColor: color.codeBg,
        }}
      >
        <Box
          component="code"
          sx={{
            flex: 1,
            p: '12px 14px',
            fontFamily: mono,
            fontSize: 13,
            color: color.codeText,
            overflowX: 'auto',
            whiteSpace: 'nowrap',
          }}
        >
          {command ?? 'Making a code…'}
        </Box>
        <Button
          disabled={!command}
          onClick={() => {
            if (!command) return;
            void navigator.clipboard.writeText(command).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            });
          }}
          sx={{ borderRadius: 0, px: 2.5, color: '#fff', borderLeft: '1px solid #ffffff22', fontWeight: 700 }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </Box>
      <Typography sx={{ ...text.caption, mt: 0.75 }}>
        The code in it works once
        {expires
          ? `, until ${new Date(expires).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
          : ''}
        .{' '}
        <Link component="button" type="button" onClick={onNewCode} sx={{ fontSize: 12, verticalAlign: 'baseline' }}>
          Get a new code
        </Link>
      </Typography>
    </Box>
  );
}

const PILL: Record<Row['state'], [string, string, string] | null> = {
  wait: null,
  run: ['In progress', color.primaryDark, color.primaryTint],
  act: ['Your move', color.primaryDark, color.primaryTint],
  ok: ['Passed', color.success, color.successTint],
  fail: ['To fix', color.danger, '#FBE9E7'],
};

/** Rows with an icon, a title, what happened, a fix when one failed, and the state on the right. */
function Checklist({ rows, action }: { rows: Row[]; action?: (r: Row) => ReactNode }) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: '16px 0 0' }}>
      {rows.map((r) => {
        const pill = PILL[r.state];
        const ok =
          r.key === 'fees' || r.key === 'register' || r.key === 'deposit' || r.key === 'join' ? 'Done' : 'Passed';
        return (
          <Box
            component="li"
            key={r.key}
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 1.5,
              py: 1.5,
              borderTop: hairline,
              '&:first-of-type': { borderTop: 0 },
            }}
          >
            <Icon state={r.state} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{r.title}</Typography>
              <Typography sx={{ ...text.secondary, mt: 0.25 }}>{r.detail}</Typography>
              {r.fix && (
                <Typography
                  sx={{
                    fontSize: 13,
                    mt: 0.75,
                    p: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: color.warningTint,
                    color: color.text,
                  }}
                >
                  {r.fix}
                </Typography>
              )}
            </Box>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
              {action?.(r)}
              {pill ? (
                <Box
                  component="span"
                  sx={{
                    fontSize: 12,
                    fontWeight: 600,
                    px: 1,
                    py: '3px',
                    borderRadius: '999px',
                    color: pill[1],
                    backgroundColor: pill[2],
                  }}
                >
                  {r.state === 'ok' ? ok : pill[0]}
                </Box>
              ) : (
                <Typography sx={text.caption}>Waiting</Typography>
              )}
            </Stack>
          </Box>
        );
      })}
    </Box>
  );
}

function Icon({ state }: { state: Row['state'] }) {
  const base = {
    width: 20,
    height: 20,
    borderRadius: '50%',
    flexShrink: 0,
    mt: '1px',
    display: 'grid',
    placeItems: 'center',
  };
  if (state === 'run')
    return <CircularProgress size={18} thickness={5} sx={{ mt: '2px', flexShrink: 0 }} aria-label="In progress" />;
  if (state === 'ok')
    return (
      <Box aria-hidden sx={{ ...base, backgroundColor: color.success, color: '#fff', fontSize: 12, fontWeight: 700 }}>
        ✓
      </Box>
    );
  if (state === 'fail')
    return (
      <Box aria-hidden sx={{ ...base, backgroundColor: color.danger, color: '#fff', fontSize: 12, fontWeight: 700 }}>
        !
      </Box>
    );
  return <Box aria-hidden sx={{ ...base, border: `2px solid ${state === 'act' ? color.primary : color.border}` }} />;
}

function Passed({ name }: { name: string }) {
  return (
    <Box
      role="status"
      sx={{
        display: 'flex',
        gap: 1,
        p: '12px 14px',
        mb: 2.5,
        borderRadius: '10px',
        backgroundColor: color.successTint,
        border: `1px solid ${color.success}33`,
      }}
    >
      <Typography sx={{ color: color.success, fontWeight: 700 }}>✓</Typography>
      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{cap(name)} passed every check.</Typography>
    </Box>
  );
}

function Ended({ title, body }: { title: string; body: string }) {
  return (
    <Box>
      <Typography component="h2" sx={text.title}>
        {title}
      </Typography>
      <Typography sx={{ ...text.body, color: color.textSecondary, mt: 1 }}>{body}</Typography>
      <Button component={RouterLink} to={PROVIDER_HOME} variant="outlined" sx={{ mt: 2 }}>
        Back to My nodes
      </Button>
    </Box>
  );
}

function Spinner({ label }: { label: string }) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="center">
      <CircularProgress size={18} />
      <Typography sx={text.secondary}>{label}</Typography>
    </Stack>
  );
}
