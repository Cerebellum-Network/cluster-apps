import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Typography } from '@cluster-apps/ui';
import { Button } from '@mui/material';
import { useWalletConnect, type ConnectedWallet } from '@cef-ai/wallet-react';

import { ApiError } from '~/api/client';
import { joinApi, type IssuedCode, type Machine, type ProviderInvite } from '~/api/join';
import { normalizeKey } from '~/api/signIn';
import { nonceOf, send, signTx } from '~/chain/extrinsic';
import { chainNow, createNode, registrationStore, signRegistration, stillGood } from '~/chain/registration';
import { cereWords, nodeDeposit, registeredBy, useChain } from '~/chain/useChain';
import { color, text } from '~/components/ui';
import { config } from '~/config';
import { shortKey } from '~/format';
import { PROVIDER_HOME } from '~/session/role';
import { SignInActions } from '~/session/SignInActions';
import { useSession } from '~/session/SessionProvider';
import { useWalletSignIn } from '~/session/useWalletSignIn';

import {
  cap,
  clusterName,
  connectView,
  endedText,
  installCommand,
  machineName,
  mayBeStarting,
  type ConnectView,
} from './connectModel';
import { Checklist, CommandBox, ConnectFrame, DepositDialog, Ended, Passed, Spinner, TextButton } from './connectParts';
import { inviteLink, readLink } from './inviteLink';
import { nodeParams } from './nodeParams';
import { message, usePolling, useSetup } from './useSetup';

/**
 * Connect a machine (T30): one page, three steps, outside the console's
 * shell. A manager's invite link opens it signed out: the provider runs one
 * command on the machine, the page checks it from outside, and then they sign
 * in, once: the wallet takes the invite and signs the registration in the same
 * session. "Start earning" sends it; the cluster covers the fees and the
 * deposit and adds the node. From My nodes (`?new=1`) a signed-in provider
 * connects the next machine the same way, with one confirmation at the end.
 */
export function ProviderConnect() {
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const chain = useChain();
  const [token, setToken] = useState(() => readLink(location.search, location.hash).token ?? inviteLink.get());
  const [refused, setRefused] = useState(() => readLink(location.search, location.hash).refused);
  // Signing in by the link goes on past the session: the wallet still has the registration to sign.
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const link = readLink(location.search, location.hash);
    if (!link.token && !link.refused) return;
    if (link.token) {
      inviteLink.set(link.token);
      setToken(link.token);
    }
    setRefused(link.refused);
    navigate({ search: link.search, hash: link.hash }, { replace: true });
  }, [location.search, location.hash, navigate]);
  // Once the wallet has claimed the invite the token goes, and an old-form link opened over it earlier no
  // longer matters: the page must not turn into "This link cannot be used" in the middle of the flow.
  const taken = useCallback(() => {
    inviteLink.clear();
    setToken(null);
    setRefused(false);
  }, []);

  if (session.restoring)
    return (
      <Box sx={{ p: 5 }}>
        <Spinner label="Checking your session…" />
      </Box>
    );
  if (refused && !token)
    return (
      <ConnectFrame title="Connect your machine" lede="" account="" steps={['now', 'later', 'later']} alerts={[]}>
        <Ended
          signedIn={!!session.info}
          title="This link cannot be used"
          body="It is an old form of invite link, which web servers keep in their logs. Ask the cluster’s team to revoke it and send you a new one."
        />
      </ConnectFrame>
    );
  if (signingIn || (token && !session.info))
    return <ByLink link={token} chain={chain} onSigningIn={setSigningIn} onTaken={taken} />;
  if (!session.info) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <SignedIn token={token} chain={chain} onTaken={taken} />;
}

/** A read that worked takes back only "Cannot read …", not what another step said. */
const dropReadError = (e: string | null) => (e?.startsWith('Cannot read') ? null : e);

type Chain = ReturnType<typeof useChain>;

/** Signed out, by the invite link: set the machine up, then sign in. */
function ByLink({
  link,
  chain,
  onSigningIn,
  onTaken,
}: {
  link: string | null;
  chain: Chain;
  onSigningIn: (b: boolean) => void;
  onTaken: () => void;
}) {
  const { api } = useSession();
  const join = useMemo(() => joinApi(api), [api]);
  // Kept here: the parent lets go of the token once the wallet has claimed it.
  const [token] = useState(link ?? '');
  const [inv, setInv] = useState<ProviderInvite | undefined>(undefined);
  const [fatal, setFatal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The machine as last seen: once the invite is claimed, the link no longer shows it. */
  const machine = useRef<Machine | undefined>(undefined);

  /** The chain may connect while the wallet is open. */
  const chainApi = useRef(chain.api);
  chainApi.current = chain.api;

  const afterSignIn = useCallback(
    async (cw: ConnectedWallet, account: string) => {
      let claimed: ProviderInvite;
      try {
        claimed = await join.claim(token);
      } catch {
        return; // signed in: the page claims again and says what is wrong
      }
      onTaken();
      const m = machine.current;
      const p = nodeParams(m?.report);
      const chainNode = chainApi.current;
      if (!chainNode || !m || p.error !== null || (await registeredBy(chainNode, m.node_key))) return;
      registrationStore.set(
        await signRegistration(
          chainNode,
          cw.signer,
          { invite: claimed.id, account, nodeKey: m.node_key, params: JSON.stringify(p.params) },
          `Register ${machineName(m)} as yours`,
        ),
      );
    },
    [join, token, onTaken],
  );
  const s = useWalletSignIn(afterSignIn);
  const signingIn = s.phase !== 'idle';
  useEffect(() => onSigningIn(signingIn), [signingIn, onSigningIn]);

  const read = useCallback(async () => {
    try {
      const i = await join.open(token);
      if (i.machine) machine.current = i.machine;
      if (i.status === 'revoked' || i.status === 'expired') inviteLink.clear();
      setInv(i);
      setError(dropReadError);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        inviteLink.clear();
        setFatal(true);
      } else setError(`Cannot read the invite: ${message(e)}`);
    }
  }, [join, token]);
  usePolling(read, !fatal && !signingIn);

  const setup = useSetup({
    inv,
    signedIn: false,
    paused: signingIn,
    issueCode: useCallback(() => join.openCode(token), [join, token]),
    check: useCallback(() => join.openChecks(token), [join, token]),
    read,
    onError: setError,
  });
  const view = connectView(inv ?? null, {
    signedIn: false,
    spendable: null,
    checking: setup.checking,
    signing: false,
    starting: mayBeStarting(inv, Date.now()),
    words: cereWords,
  });

  let main: ReactNode;
  if (fatal)
    main = (
      <Ended
        signedIn={false}
        title="This link cannot be used"
        body="It is not an invite link of this cluster. Check that it was copied whole, or ask the cluster’s team for a new one."
      />
    );
  else if (!inv) main = <Spinner label="Reading…" />;
  else if (view.phase === 'ended')
    main = (
      <Ended
        signedIn={false}
        title="This link no longer works"
        body="Ask the cluster’s team for a new one, then run its command on the machine."
      />
    );
  else if (view.phase === 'signin')
    main = (
      <>
        {view.checksPassed && <Passed name={view.name} rows={view.setup} />}
        <Typography component="h2" sx={text.title}>
          Sign in
        </Typography>
        <Typography sx={{ ...text.body, color: color.textSecondary, mt: 0.75, mb: 2.5 }}>
          {inv.status === 'open'
            ? 'Your SSCP wallet receives your payouts and signs you in to the Cluster Console. New here? Create one now.'
            : 'This link is already in use. Sign in with the wallet that took it.'}
        </Typography>
        <Box sx={{ maxWidth: 360 }}>
          <SignInActions s={s} />
        </Box>
        {inv.status === 'open' && (
          <Typography sx={{ ...text.caption, mt: 1.5 }}>
            Your browser asks for Face ID, Touch ID or your device PIN, once. The wallet also asks you to confirm that{' '}
            {view.name} is yours.
          </Typography>
        )}
      </>
    );
  else main = <SetUp inv={inv} view={view} setup={setup} />;

  return (
    <ConnectFrame
      title="Connect your machine"
      lede="Three steps, about fifteen minutes. No account needed until your machine passes."
      cluster={inv ? clusterName(inv) : undefined}
      account=""
      steps={view.steps}
      alerts={error ? [{ text: error, onClose: () => setError(null) }] : []}
    >
      {main}
    </ConnectFrame>
  );
}

/** Set up a node: the command, then every check with its fix. */
function SetUp({
  inv,
  view,
  setup,
}: {
  inv: ProviderInvite;
  view: ConnectView;
  setup: {
    code: IssuedCode | null;
    newCode: () => Promise<void>;
    checking: boolean;
    runChecks: () => Promise<void>;
  };
}) {
  const { code, newCode, checking, runChecks } = setup;
  return (
    <>
      <Typography component="h2" sx={text.title}>
        Set up a node
      </Typography>
      <Typography sx={{ ...text.body, color: color.textSecondary, mt: 0.75 }}>
        Run this on the machine, over SSH or on the machine itself. It needs sudo: it installs the node as a system
        service.
      </Typography>
      {inv.machine ? (
        <Typography sx={{ ...text.secondary, mt: 1.5 }}>
          {cap(view.name)} ran the command. If it stops, run the same command again: it keeps its key.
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
      <Checklist rows={view.setup} />
      {inv.checks && !inv.checks.passed && !checking && (
        <Button variant="outlined" sx={{ mt: 2 }} onClick={() => void runChecks()}>
          Check again
        </Button>
      )}
    </>
  );
}

/** Why the link or the next machine could not be taken, in a provider's words. */
const takeError = (e: unknown) => {
  const code = e instanceof ApiError ? e.code : '';
  if (code === 'machine_limit') return 'You have as many machines in this cluster as a provider may have.';
  if (code === 'invite_used') return 'This invite link was already used by another wallet.';
  if (code === 'invite_expired' || code === 'invite_revoked')
    return 'This invite link no longer works. Ask the cluster’s team for a new one.';
  if (code === 'wallet_has_invite')
    return 'This wallet is still connecting another machine. Finish that one from My nodes, then open the link again.';
  return message(e);
};

/** Why the cluster kept no place, in a provider's words; final when asking again cannot help. */
const placeRefusal = (e: unknown): { error: string; final: boolean } => {
  const code = e instanceof ApiError ? e.code : '';
  if (code === 'allowlist_requests_used')
    return {
      error: 'This invite has asked for a place as many times as it may. Ask the cluster’s team for a new link.',
      final: true,
    };
  if (code === 'stake_reclaiming')
    return {
      error:
        'the cluster is still taking back the deposit from this machine’s earlier connection. Ask again once that is done, in a few minutes.',
      final: false,
    };
  if (code === 'mode_not_joinable')
    return {
      error:
        'only storage nodes join this cluster for now, and this machine is set up for something else. Run the command from this page on it again, then ask again.',
      final: false,
    };
  return { error: message(e), final: false };
};

/** Signed in: the machine of the wallet's invite, up to "is earning". */
function SignedIn({ token, chain, onTaken }: { token: string | null; chain: Chain; onTaken: () => void }) {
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
  const [started, setStarted] = useState(false);
  const [signing, setSigning] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [spendable, setSpendable] = useState<bigint | null>(null);
  const [deposit, setDeposit] = useState<bigint | null>(null);
  const [aboutDeposit, setAboutDeposit] = useState(false);
  const [kept, setKept] = useState(() => registrationStore.get());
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
    const fresh = params.get('new') === '1';
    void (async () => {
      let answered = true;
      try {
        if (token) await join.claim(token);
        else if (fresh) {
          try {
            await join.another();
          } catch (e) {
            // A machine already joining is the one to finish; anything else is said.
            if (!(e instanceof ApiError && e.code === 'wallet_has_invite')) throw e;
          }
        }
      } catch (e) {
        answered = e instanceof ApiError; // else the backend was not reached: a reload tries the link again
        setFatal(takeError(e));
      } finally {
        if (token && answered) onTaken();
        if (fresh) setParams({}, { replace: true });
        setOpening(false);
      }
    })();
  }, [join, token, onTaken, params, setParams]);

  const read = useCallback(async () => {
    try {
      const [mine, all] = await Promise.all([join.mine(), join.mineAll().catch(() => null)]);
      setInv(mine);
      if (all && mine) setAnother(all.invites.some((i) => i.id !== mine.id && i.join?.stage === 'joined'));
      setError(dropReadError);
    } catch (e) {
      // The session ended: back to sign-in, which returns here.
      if (e instanceof ApiError && e.isUnauthorized) window.dispatchEvent(new Event('cluster-console:session-expired'));
      else setError(`Cannot read your machine: ${message(e)}`);
    }
  }, [join]);
  usePolling(read, !opening && !fatal);

  // What the wallet can spend: the cluster's fees show up here.
  useEffect(() => {
    if (!chain.api || !account) return;
    let unsub: (() => void) | null = null;
    let live = true;
    void chain.api.query.system
      .account('0x' + account, (a: unknown) => {
        const d = (a as { data: { free: { toBigInt(): bigint }; frozen: { toBigInt(): bigint } } }).data;
        setSpendable(d.free.toBigInt() - d.frozen.toBigInt());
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

  const setup = useSetup({
    inv,
    signedIn: true,
    issueCode: join.issueCode,
    check: join.runChecks,
    read,
    onError: setError,
  });

  const stage = inv?.join?.stage ?? 'none';
  // Signing stays "under way" until the backend reads the node from the finalized chain.
  const inFlight = signing || (sentAt !== null && stage === 'none' && Date.now() - sentAt < 180_000);
  const node = nodeParams(inv?.machine?.report);
  const nodeJson = node.error === null ? JSON.stringify(node.params) : null;
  const presigned =
    !!kept && kept.invite === inv?.id && kept.nodeKey === inv.machine?.node_key && kept.params === nodeJson;
  const amount = deposit !== null ? cereWords(deposit) : undefined;
  const [place, setPlace] = useState<{ error: string; final: boolean } | null>(null);
  const view = connectView(inv ?? null, {
    signedIn: true,
    spendable,
    presigned,
    checking: setup.checking,
    signing: inFlight,
    sent: sentAt !== null && inFlight,
    starting: mayBeStarting(inv, Date.now()),
    deposit: amount,
    place: place ?? undefined,
    words: cereWords,
  });

  // Ask the cluster for a place (and the fees). An invite may ask only a few times, so the page asks by
  // itself once, when the checks pass; after that only the provider does, at "Start earning" or on the
  // deposit's row (the join's, once the deposit is down). Until there is a place, nothing is registered.
  const inviteId = inv?.id;
  const online = !!inv?.machine?.online;
  const [asking, setAsking] = useState(false);
  const askForPlace = useCallback(async () => {
    setAsking(true);
    try {
      await join.askToJoin();
      setPlace(null);
      await read();
    } catch (e) {
      setPlace(placeRefusal(e));
    } finally {
      setAsking(false);
    }
  }, [join, read]);
  const askedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!inviteId || !view.needsPlace || askedFor.current === inviteId) return;
    askedFor.current = inviteId;
    void askForPlace();
  }, [inviteId, view.needsPlace, askForPlace]);
  const placeAlert =
    (view.needsPlace || view.askAgain) && !online
      ? `${cap(view.name)} has stopped reporting. Start it again: the cluster keeps a place only for a machine that reports.`
      : null;

  // Register the node as the wallet's (create_node): what was signed at sign-in, else the wallet signs now.
  const walletKey = wallet.wallet ? normalizeKey(wallet.wallet.publicKeyHex) : null;
  const confirm = useCallback(async () => {
    setError(null);
    const { api } = chain;
    if (!api) return setError('Not connected to the blockchain yet.');
    if (!inv?.machine) return setError('The machine has not reported yet.');
    const p = nodeParams(inv.machine.report);
    if (p.error !== null) return setError(p.error);
    const nodeKey = inv.machine.node_key;
    const json = JSON.stringify(p.params);
    setSigning(true);
    try {
      const owner = await registeredBy(api, nodeKey);
      if (owner === account) return setSentAt(Date.now()); // already on the chain: wait for the backend to read it
      if (owner) throw new Error('Another account already registered a node with this key.');

      const before = registrationStore.get();
      if (before) {
        const { head, ...at } = await chainNow(api);
        const now = { invite: inv.id, account, nodeKey, params: json, nonce: await nonceOf(api, account), ...at };
        // Used once, whatever comes of it: after a refusal the wallet signs a new one.
        registrationStore.clear();
        if (stillGood(before, now, head)) {
          try {
            await send(api, api.tx(before.tx));
            return setSentAt(Date.now());
          } finally {
            setKept(null);
          }
        }
        setKept(null);
      }

      const w = wallet.wallet;
      if (!w) return void (await wallet.connect()); // the effect below signs once the wallet is connected
      if (normalizeKey(w.publicKeyHex) !== account)
        throw new Error(`Your wallet is signed in as ${shortKey(w.publicKeyHex)}, not the account of this console.`);
      const { tx } = await signTx(
        api,
        createNode(api, nodeKey, json),
        account,
        w.signer,
        `Register ${view.name} as yours`,
      );
      await send(api, tx);
      setSentAt(Date.now());
    } catch (e) {
      setError(message(e));
    } finally {
      setSigning(false);
      await read();
    }
  }, [chain, wallet, account, inv, view.name, read]);

  // After "Start earning": go on as soon as the fees are there and there is a signature or a wallet to sign.
  const autoAt = useRef<string | null>(null);
  useEffect(() => {
    if (!started || !view.confirm || inFlight || !inviteId || !(presigned || walletKey)) return;
    const at = `${inviteId}:${presigned ? 'signed' : 'wallet'}`;
    if (autoAt.current === at) return;
    autoAt.current = at;
    void confirm();
  }, [started, view.confirm, inFlight, walletKey, presigned, inviteId, confirm]);

  const start = () => {
    setStarted(true);
    if (view.askAgain) void askForPlace();
    if (!presigned && !wallet.wallet) void wallet.connect().catch(() => {}); // the row offers it again
  };

  let main: ReactNode;
  if (fatal) main = <Ended title="This machine cannot be connected now" body={fatal} />;
  else if (inv === undefined) main = <Spinner label="Reading…" />;
  else if (inv === null)
    main = (
      <Ended
        title="No machine to connect"
        body="Your first machine comes with an invite link from the cluster’s team. Open the link they sent you."
      />
    );
  else if (view.phase === 'ended') main = <Ended {...endedText(inv)} />;
  else if (view.phase === 'setup') main = <SetUp inv={inv} view={view} setup={setup} />;
  else if (view.phase === 'earn' && !started && stage === 'none' && !inFlight)
    main = (
      <>
        <Passed name={view.name} rows={view.setup} />
        <Typography component="h2" sx={text.title}>
          Start earning
        </Typography>
        <Typography sx={{ ...text.body, color: color.textSecondary, mt: 0.75 }}>
          {cap(view.name)} needs a deposit{amount ? ` of ${amount}` : ''} to start earning, and the cluster puts it down
          for you. It costs you nothing.{' '}
          <TextButton onClick={() => setAboutDeposit(true)}>How the deposit works</TextButton>
        </Typography>
        <DepositDialog open={aboutDeposit} amount={amount} onClose={() => setAboutDeposit(false)} />
        <Button variant="contained" size="large" sx={{ mt: 2 }} onClick={start}>
          Start earning
        </Button>
        <Typography sx={{ ...text.caption, mt: 1 }}>
          {presigned
            ? `Nothing more to confirm. We register ${view.name} as yours and add it to the cluster.`
            : `Your wallet asks you to confirm once, to register ${view.name} as yours.`}
        </Typography>
      </>
    );
  else if (view.phase === 'earn')
    main = (
      <>
        <Typography component="h2" sx={text.title}>
          Start earning
        </Typography>
        <Checklist
          rows={view.earn}
          done="Done"
          action={(r) =>
            r.state !== 'act' ? null : r.key === 'deposit' || r.key === 'join' ? (
              <Button size="small" variant="contained" disabled={asking} onClick={() => void askForPlace()}>
                Ask for a place again
              </Button>
            ) : !presigned ? (
              <Button size="small" variant="contained" onClick={() => void confirm()}>
                {walletKey ? 'Confirm in your wallet' : 'Open your wallet'}
              </Button>
            ) : null
          }
        />
      </>
    );
  else
    main = (
      <Box
        sx={{ border: `1px solid ${color.success}33`, backgroundColor: color.successTint, borderRadius: '12px', p: 3 }}
      >
        <Typography component="h2" sx={text.title}>
          {cap(view.name)} is earning
        </Typography>
        <Typography sx={{ ...text.body, color: color.textSecondary, mt: 1, maxWidth: 520 }}>
          It is a node of {clusterName(inv)} and gets developers’ work from now on. What it earns is paid to your wallet
          in CERE.
        </Typography>
        <Button variant="contained" sx={{ mt: 2 }} onClick={() => navigate(PROVIDER_HOME)}>
          Open the Cluster Console
        </Button>
      </Box>
    );

  return (
    <ConnectFrame
      title={another ? 'Connect another machine' : 'Connect your machine'}
      lede={
        another
          ? 'Run one command on the new machine, then start earning. Same account, no new sign-in.'
          : 'Three steps, about fifteen minutes.'
      }
      cluster={inv ? clusterName(inv) : undefined}
      account={account}
      steps={view.steps}
      alerts={[
        ...(error ? [{ text: error, onClose: () => setError(null) }] : []),
        ...(placeAlert ? [{ text: placeAlert }] : []),
        ...(chain.error && view.phase === 'earn' ? [{ text: chain.error }] : []),
      ]}
    >
      {main}
    </ConnectFrame>
  );
}
