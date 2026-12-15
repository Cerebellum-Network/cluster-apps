import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@cluster-apps/ui';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';

import { Pill, Section } from '~/components';
import { AGENT_RUN_KIND, LABEL } from '~/compute/agentRun';
import { POLL, useEgressLog, useNow, useSandbox, useUsageRecords } from '~/compute/hooks';
import { recordSumsLine } from '~/compute/billing';
import { exitReasonInfo, memoryKind } from '~/compute/exitReasons';
import { fmtAgo, fmtDateTime, fmtLimit, fmtMib, sumRecords } from '~/compute/format';
import { fmtSpan, retainLine, shortDigest, startSteps, timeToReady } from '~/compute/lifecycle';
import { cpuLine, memoryLine } from '~/compute/resources';
import { RESOLUTION_NOTE } from '~/compute/credentials';
import { isLive, type Sandbox, type SandboxSecret } from '~/compute/types';
import { color, mono, text } from '~/theme/tokens';
import { useCopy } from '~/hooks/useCopy';
import { Count, Tabs } from '../components/bits';
import { quoteArg } from '../components/commandLine';
import ExecPanel from '../components/detail/ExecPanel';
import FilesPanel from '../components/detail/FilesPanel';
import LogsPanel from '../components/detail/LogsPanel';
import RecordsTable from '../components/detail/RecordsTable';
import TerminateDialog from '../components/detail/TerminateDialog';
import SandboxEgress from '../components/egress/SandboxEgress';
import UsageMeter from '../components/detail/UsageMeter';
import CredentialList from '../components/credentials/CredentialList';
import SandboxSecretDialog from '../components/credentials/SandboxSecretDialog';
import { Field, Mono, NoBalance, ReadError, RuleCredentials, SandboxStatusLabel } from '../components/ui';

type Tab = 'logs' | 'exec' | 'files' | 'egress' | 'usage';
const TABS: Tab[] = ['logs', 'exec', 'files', 'egress', 'usage'];

/** CPU use in cores between two readings of the live usage (above the request while it bursts). */
function useCpuHistory(sb: Sandbox | undefined): number[] {
  const prev = useRef<{ id: string; wall: number; cpu: number } | null>(null);
  const [hist, setHist] = useState<number[]>([]);
  useEffect(() => {
    if (!sb) return;
    const p = prev.current;
    const cur = { id: sb.id, wall: sb.usage.wall_s, cpu: sb.usage.cpu_s };
    if (p && p.id === cur.id && cur.wall > p.wall) {
      const cores = (cur.cpu - p.cpu) / (cur.wall - p.wall);
      setHist((h) => [...h.slice(-59), Math.max(0, cores)]);
    }
    prev.current = cur;
  }, [sb]);
  return hist;
}

/** An image digest, short; the whole of it on hover, copied on click. */
const Digest = ({ digest }: { digest: string }) => {
  const [copied, copy] = useCopy();
  return (
    <Box
      component="button"
      type="button"
      onClick={() => copy(digest)}
      title={`${digest}\nCopy`}
      sx={{
        appearance: 'none',
        border: 'none',
        background: 'none',
        padding: 0,
        cursor: 'pointer',
        fontFamily: mono,
        fontSize: 12,
        color: color.textSecondary,
        '&:hover': { color: color.primary },
        '&:focus-visible': { outline: `2px solid ${color.primary}`, outlineOffset: 2, borderRadius: 2 },
      }}
    >
      {copied ? 'Copied' : shortDigest(digest)}
    </Box>
  );
};

/** The exit reason in plain words, its kind (`exit_kind`, as the API and its events give it), and what happened. */
const ExitField = ({ sb }: { sb: Sandbox }) => {
  if (!sb.exit_reason && !sb.exit_kind) return null;
  const info = exitReasonInfo(sb.exit_reason ?? '', sb);
  // The memory and balance endings say what happened in their banner above.
  const explained = memoryKind(sb.exit_kind) || sb.exit_kind === 'insufficient_balance';
  const said = [info.detail, info.action].filter(Boolean).join(' ');
  return (
    <Field label="Exit reason">
      <Stack direction="row" gap="6px" alignItems="center" justifyContent="flex-end" flexWrap="wrap">
        <span>{info.label}</span>
        {sb.exit_kind && (
          <Pill title="exit_kind: the class of the exit reason, as the API and its events give it">
            <Box component="span" sx={{ fontFamily: mono }}>
              {sb.exit_kind}
            </Box>
          </Pill>
        )}
      </Stack>
      {said && !explained && <Typography sx={{ ...text.caption, marginTop: '4px' }}>{said}</Typography>}
      {sb.exit_reason && sb.exit_reason !== info.label && (
        <Typography sx={{ ...text.caption, fontFamily: mono, marginTop: '2px' }}>{sb.exit_reason}</Typography>
      )}
    </Field>
  );
};

/**
 * The start broken down: created, the image pulled (its time and size) or
 * found on the node, started (billing starts) and ready, each as the time
 * since the create. A step not reported yet waits while it starts.
 */
const StartBreakdown = ({ sb }: { sb: Sandbox }) => {
  const steps = startSteps(sb);
  const ready = timeToReady(sb);
  return (
    <Section
      title="Start"
      actions={
        ready ? (
          <Typography sx={{ ...text.secondary, fontVariantNumeric: 'tabular-nums' }}>{ready} to ready</Typography>
        ) : null
      }
    >
      <Box component="ol" sx={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {steps.map((s, i) => (
          <Stack
            component="li"
            key={s.id}
            direction="row"
            justifyContent="space-between"
            alignItems="baseline"
            gap={2}
            title={s.hint}
            sx={{ position: 'relative', padding: '6px 0 6px 20px' }}
          >
            {i < steps.length - 1 && (
              <Box
                aria-hidden
                sx={{
                  position: 'absolute',
                  left: '3.5px',
                  top: 20,
                  bottom: -8,
                  width: '1px',
                  backgroundColor: steps[i + 1].state === 'done' ? color.primary : color.border,
                }}
              />
            )}
            <Box
              aria-hidden
              sx={{
                position: 'absolute',
                left: 0,
                top: 12,
                width: 8,
                height: 8,
                borderRadius: '50%',
                boxSizing: 'border-box',
                ...(s.state === 'done'
                  ? { backgroundColor: color.primary }
                  : { border: `1.5px solid ${color.textTertiary}`, backgroundColor: color.surface }),
              }}
            />
            <Typography sx={{ ...text.secondary, flexShrink: 0 }}>{s.label}</Typography>
            <Typography
              sx={{
                fontSize: 14,
                textAlign: 'right',
                fontVariantNumeric: 'tabular-nums',
                color: s.state === 'done' ? color.text : color.textTertiary,
              }}
            >
              {s.value}
            </Typography>
          </Stack>
        ))}
      </Box>
      <Typography sx={{ ...text.caption, marginTop: '8px' }}>
        {sb.startup_ms != null ? `Its node took ${fmtSpan(sb.startup_ms)} from taking the create to running it. ` : ''}
        Billing starts when it starts; getting the image is not billed.
      </Typography>
    </Section>
  );
};

const Details = ({ sb }: { sb: Sandbox }) => {
  const now = useNow(5000);
  return (
    <Section title="Details">
      <Field label="Node">
        <Mono title={sb.node}>{sb.node ? `${sb.node.slice(0, 16)}…` : 'not placed'}</Mono>
      </Field>
      <Field label="Runtime">
        <Pill>{sb.runtime}</Pill>
      </Field>
      <Field label="Image">
        <Mono>{sb.image.ref}</Mono>
        {sb.image.digest && (
          <Box>
            <Digest digest={sb.image.digest} />
          </Box>
        )}
      </Field>
      {sb.registry_credential && (
        <Field label="Pulled with">
          <Mono title="The registry credential the node pulled the image with">{sb.registry_credential}</Mono>
        </Field>
      )}
      <Field label="Command">
        <Mono>{sb.command.map(quoteArg).join(' ')}</Mono>
      </Field>
      <Field label="Workdir">
        <Mono>{sb.workdir}</Mono>
      </Field>
      <Field label="CPU">{cpuLine(sb.resources)}</Field>
      <Field label="Memory">{memoryLine(sb.resources)}</Field>
      {sb.resources.disk ? <Field label="Disk">{fmtMib(sb.resources.disk)}</Field> : null}
      {sb.resources.pids ? <Field label="Processes">up to {sb.resources.pids}</Field> : null}
      <Field label="Stops after">
        {sb.timeout_s
          ? `${fmtLimit(sb.timeout_s)}${sb.idle_timeout_s ? `, or ${fmtLimit(sb.idle_timeout_s)} idle` : ''}`
          : sb.idle_timeout_s
            ? `${fmtLimit(sb.idle_timeout_s)} idle (no timeout)`
            : 'No timeout'}
      </Field>
      {sb.retain && (
        <Field label="Keeps files">
          <Mono>{sb.retain.paths.join(', ')}</Mono>
          <Typography sx={text.caption}>{retainLine(sb.retain)}</Typography>
        </Field>
      )}
      {sb.ended_at && (
        <Field label="Ended">
          <span title={fmtDateTime(sb.ended_at)}>{fmtAgo(sb.ended_at, now)}</span>
        </Field>
      )}
      <ExitField sb={sb} />
      {sb.exit_code != null && <Field label="Exit code">{sb.exit_code}</Field>}
      {sb.env_keys.length > 0 && (
        <Field label="Environment">
          <Mono>{sb.env_keys.join(', ')}</Mono>
        </Field>
      )}
      {Object.keys(sb.labels).length > 0 && (
        <Field label="Labels">
          <Stack direction="row" gap="4px" flexWrap="wrap" justifyContent="flex-end">
            {Object.entries(sb.labels).map(([k, v]) => (
              <Pill key={k}>
                {k}={v}
              </Pill>
            ))}
          </Stack>
        </Field>
      )}
    </Section>
  );
};

/** The side panel's summary of the allow-list; the Egress tab edits it. */
const EgressRules = ({ sb, onOpen }: { sb: Sandbox; onOpen: () => void }) => (
  <Section
    title="Network access"
    actions={
      <Button size="small" variant="text" color="secondary" onClick={onOpen}>
        {isLive(sb.status) ? 'Change' : 'Log'}
      </Button>
    }
  >
    <Typography sx={{ ...text.secondary, marginBottom: '10px' }}>
      The egress proxy allows only these. Everything else is refused and logged.
    </Typography>
    {sb.egress.allow.length ? (
      <Stack spacing="8px">
        {sb.egress.allow.map((r, i) => (
          <Stack key={`${r.host}-${i}`} direction="row" alignItems="center" justifyContent="space-between" gap="8px">
            <Box minWidth={0}>
              <Box component="span" sx={{ fontFamily: mono, fontSize: 12.5, fontWeight: 600 }}>
                {r.host}
                {r.path_prefix ?? ''}
              </Box>
              <Box component="span" sx={{ ...text.caption, marginLeft: '6px' }}>
                {r.methods.join(', ')}
              </Box>
            </Box>
            <RuleCredentials rule={r} />
          </Stack>
        ))}
      </Stack>
    ) : (
      <Typography sx={text.secondary}>No hosts allowed: no network access.</Typography>
    )}
  </Section>
);

/**
 * The sandbox's own credentials (given at create): name, header and hosts,
 * never a value. While it runs, each value can be replaced (an access token
 * its owner refreshed); they are dropped when the sandbox ends.
 */
const OwnCredentials = ({ sb }: { sb: Sandbox }) => {
  const [replacing, setReplacing] = useState<SandboxSecret | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const live = isLive(sb.status);
  if (!sb.secrets?.length) return null;
  return (
    <Section title="Credentials">
      <Typography sx={{ ...text.secondary, marginBottom: '6px' }}>
        {live
          ? 'This sandbox’s own: the egress proxy adds them to the requests its rules allow, and drops them when the sandbox ends.'
          : 'This sandbox’s own. They were dropped when it ended.'}
      </Typography>
      <CredentialList
        items={sb.secrets}
        actions={
          live
            ? (name) => (
                <Button
                  size="small"
                  variant="text"
                  color="secondary"
                  onClick={() => {
                    setNotice(null);
                    setReplacing(sb.secrets?.find((x) => x.name === name) ?? null);
                  }}
                >
                  Replace
                </Button>
              )
            : undefined
        }
      />
      {notice && (
        <Alert severity="success" sx={{ marginTop: '8px' }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      <Typography sx={{ ...text.caption, marginTop: '8px' }}>{RESOLUTION_NOTE}</Typography>
      {replacing && (
        <SandboxSecretDialog
          sandboxId={sb.id}
          secret={replacing}
          onClose={(done) => {
            if (done) setNotice(`Replaced ${replacing.name}. The sandbox’s next request uses the new value.`);
            setReplacing(null);
          }}
        />
      )}
    </Section>
  );
};

/** Shown on a sandbox the node stopped for memory: which kind, and what to raise. */
const MemoryEnding = ({ sb }: { sb: Sandbox }) => {
  if (!memoryKind(sb.exit_kind)) return null;
  const info = exitReasonInfo(sb.exit_reason ?? '', sb);
  return (
    <Alert severity="error" sx={{ marginBottom: '16px' }}>
      <strong>{info.label}.</strong> {info.detail} {info.action}
    </Alert>
  );
};

/** Shown on a sandbox the node stopped because the bucket ran out of balance, with the way to top up. */
const BalanceEnding = ({ sb }: { sb: Sandbox }) =>
  sb.exit_kind === 'insufficient_balance' ? (
    <Box marginBottom="16px">
      <NoBalance title="Stopped: the bucket ran out of balance.">
        {sb.labels[LABEL.kind] === AGENT_RUN_KIND
          ? 'Top up, then run the agent again.'
          : 'Top up, then create a new sandbox.'}
      </NoBalance>
    </Box>
  ) : null;

/** Shown on a sandbox an agent run used: which agent, which run. */
const AgentBanner = ({ sb }: { sb: Sandbox }) => {
  if (sb.labels[LABEL.kind] !== AGENT_RUN_KIND) return null;
  const run = sb.labels[LABEL.run];
  return (
    <Stack
      direction="row"
      alignItems="center"
      justifyContent="space-between"
      gap="12px"
      flexWrap="wrap"
      sx={{
        marginBottom: '16px',
        padding: '12px 18px',
        borderRadius: '12px',
        border: `1px solid ${color.primary}`,
        backgroundColor: color.primaryTint,
      }}
    >
      <Typography sx={{ fontSize: 14 }}>
        An agent run: <strong>{sb.labels[LABEL.agent] ?? 'unnamed'}</strong> (
        {sb.labels[LABEL.harness] ?? 'unknown harness'})
        {run && (
          <>
            , run <Mono>{run}</Mono>
          </>
        )}
        .{' '}
        <Box component="span" sx={text.secondary}>
          Its network rules, logs and usage are this sandbox’s.
        </Box>
      </Typography>
      {run && (
        <Button component={NavLink} to={`/agents/runs/${run}`} size="small" variant="contained">
          Open the run
        </Button>
      )}
    </Stack>
  );
};

const SandboxDetail = () => {
  const { id } = useParams<{ id: string }>();
  const { data: polledData, error, loading, at, reload } = useSandbox(id);
  const [terminated, setTerminated] = useState<Sandbox | null>(null);
  // A rule change answers with the sandbox as it is now: show that until the next poll catches up.
  const [changed, setChanged] = useState<{ sb: Sandbox; at: number } | null>(null);
  const polled = changed && (at ?? 0) < changed.at ? changed.sb : polledData;
  const sb = terminated && polled && terminated.id === polled.id && isLive(polled.status) ? terminated : polled;
  const egress = useEgressLog({ sandbox_id: id });
  // Once the sandbox has ended, its final record follows within seconds: read
  // every few seconds until it is in, then at the usual pace.
  const [awaitFinal, setAwaitFinal] = useState(false);
  const records = useUsageRecords({ sandbox_id: id }, undefined, awaitFinal ? POLL.detail : POLL.records);
  const ended = !!sb && !isLive(sb.status);
  // Past the read's cap the final record may be one it left out: waiting for it would poll for ever.
  const hasFinal = (records.data?.items ?? []).some((r) => r.final) || !!records.data?.truncated;
  const reloadRecords = records.reload;
  useEffect(() => {
    setAwaitFinal(ended && !hasFinal);
    if (ended && !hasFinal) reloadRecords();
  }, [ended, hasFinal, reloadRecords]);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'logs';
  const setTab = (t: Tab) => {
    params.set('tab', t);
    setParams(params, { replace: true });
  };
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [filesKey, setFilesKey] = useState(0);
  const cpuHistory = useCpuHistory(sb);

  if (!sb) {
    return (
      <Box padding="40px" display="flex" justifyContent="center">
        {loading ? <CircularProgress size={24} /> : <ReadError what={`sandbox ${id}`} error={error ?? 'not found'} />}
      </Box>
    );
  }

  const live = isLive(sb.status);
  const entries = (egress.data?.items ?? []).filter((e) => e.decision !== 'policy');
  const refused = entries.filter((e) => e.decision === 'denied').length;
  const recs = [...(records.data?.items ?? [])].sort((a, b) => Date.parse(b.period_end) - Date.parse(a.period_end));
  const totals = sumRecords(recs);

  return (
    <Box>
      <Box sx={{ marginBottom: '6px' }}>
        <Box
          component={NavLink}
          to="/sandboxes/list"
          sx={{ ...text.secondary, textDecoration: 'none', '&:hover': { color: color.primary } }}
        >
          Sandboxes
        </Box>
      </Box>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        gap={2}
        marginBottom="16px"
        flexWrap="wrap"
      >
        <Stack direction="row" alignItems="center" gap="14px" minWidth={0} flexWrap="wrap">
          <Typography
            component="h1"
            sx={{ ...text.pageTitle, fontFamily: mono, fontSize: 20, letterSpacing: '-0.02em' }}
          >
            {sb.id}
          </Typography>
          <SandboxStatusLabel sb={sb} withReason={sb.status === 'failed' || sb.status === 'terminated'} />
        </Stack>
        <Stack direction="row" spacing={1.5} alignItems="center">
          {error && (
            <Typography sx={{ ...text.caption, color: color.danger }} title={error}>
              Refresh failed
            </Typography>
          )}
          {live && (
            <Button variant="outlined" color="error" onClick={() => setTerminateOpen(true)}>
              Terminate
            </Button>
          )}
        </Stack>
      </Stack>

      <AgentBanner sb={sb} />
      <MemoryEnding sb={sb} />
      <BalanceEnding sb={sb} />

      <Box marginBottom="16px">
        <UsageMeter sandbox={sb} cpuHistory={cpuHistory} />
      </Box>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 360px' },
          gap: '16px',
          alignItems: 'start',
        }}
      >
        <Section>
          <Box marginTop="-8px" marginBottom="16px">
            <Tabs<Tab>
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'logs', label: 'Logs' },
                { id: 'exec', label: 'Exec' },
                {
                  id: 'files',
                  label: <>Files {!live && sb.retained.length > 0 && <Count n={sb.retained.length} />}</>,
                },
                {
                  id: 'egress',
                  label: (
                    <>
                      Egress <Count n={entries.length} />
                      {refused > 0 && <Count n={refused} tone="danger" />}
                    </>
                  ),
                },
                {
                  id: 'usage',
                  label: (
                    <>
                      Usage <Count n={recs.length} />
                    </>
                  ),
                },
              ]}
            />
          </Box>
          {tab === 'logs' && <LogsPanel id={sb.id} status={sb.status} />}
          {tab === 'exec' && (
            <ExecPanel
              id={sb.id}
              status={sb.status}
              workdir={sb.workdir || '/workspace'}
              egress={sb.egress}
              onRan={() => setFilesKey((k) => k + 1)}
            />
          )}
          {tab === 'files' && <FilesPanel sb={sb} refreshKey={filesKey} />}
          {tab === 'egress' && (
            <SandboxEgress
              sb={sb}
              log={egress}
              onUpdated={(next) => {
                setChanged({ sb: next, at: Date.now() });
                reload();
              }}
            />
          )}
          {tab === 'usage' && (
            <Box>
              <Typography sx={{ ...text.secondary, marginBottom: '10px' }}>
                {live ? 'So far: ' : hasFinal ? 'In all: ' : 'So far (the last minute is on its way): '}
                {recordSumsLine(totals)}. One row per minute it ran.
              </Typography>
              {records.data?.truncated && (
                <Typography sx={{ ...text.secondary, color: color.danger, marginBottom: '10px' }} role="status">
                  Only the first {recs.length} minutes are read: the totals above and the rows below are partial.
                </Typography>
              )}
              {records.error && !records.data ? (
                <ReadError what="its usage" error={records.error} />
              ) : (
                <RecordsTable records={recs} />
              )}
            </Box>
          )}
        </Section>
        <Stack gap="16px">
          <Details sb={sb} />
          <StartBreakdown sb={sb} />
          {tab !== 'egress' && <EgressRules sb={sb} onOpen={() => setTab('egress')} />}
          <OwnCredentials sb={sb} />
        </Stack>
      </Box>

      {terminateOpen && <TerminateDialog sb={sb} open onClose={() => setTerminateOpen(false)} onDone={setTerminated} />}
    </Box>
  );
};

/** Keyed by id, so moving between sandboxes starts fresh. */
const SandboxDetailRoute = () => {
  const { id } = useParams<{ id: string }>();
  return <SandboxDetail key={id} />;
};

export default SandboxDetailRoute;
