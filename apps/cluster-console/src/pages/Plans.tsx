import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, LoadingButton, Stack, Typography } from '@cluster-apps/ui';
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
} from '@mui/material';
import { Add, Close, DeleteOutline, TuneOutlined } from '@mui/icons-material';

import type { StorageView } from '~/api/metricsTypes';
import { PaymentError } from '~/api/payment';
import { plansApi, type AdminPlan, type CapacitySettings, type PlanSettings, type PlanTerms } from '~/api/plans';
import type { InferenceView, SourceError } from '~/api/types';
import { color, CouldNotRead, hairline, Loading, NotYet, PageHeader, Panel, Pill, text } from '~/components/ui';
import { bytes, num } from '~/format';
import { usePaymentApi } from '~/hooks/usePaymentApi';
import { usePoll, useView } from '~/hooks/useView';

import {
  capacityCheck,
  capacityGaps,
  capacityModels,
  changedSince,
  changeOf,
  counted,
  dirty,
  draftOf,
  rebase,
  SELL_UP_TO,
  storageFigure,
  storageHow,
  type CapacityCheck,
  type CapacityRow,
  type Draft,
  type Field,
  type Load,
  type PlanChange,
  type StorageFigure,
} from './plansEdit';
import {
  emptyTerms,
  feeLabel,
  holders,
  idFromName,
  limitLines,
  PLAN_ID,
  publishImpact,
  termsFromForm,
  unpinImpact,
  usd,
  type FormErrors,
  type TermsForm,
} from './plansModel';

const newKey = () => crypto.randomUUID();

/** What the Payment Service answers only its manager says when it refuses this wallet. */
const NOT_MANAGER =
  'It answers only the cluster’s manager on the blockchain and its operators, and this wallet is neither.';

/** A failed change in words: a session to sign in again, a wallet that is not the manager's, else what the service said. */
const failure = (e: unknown) => {
  if (e instanceof PaymentError && e.status === 401)
    return 'Sign in again: the wallet’s token for the Payment Service has expired.';
  if (e instanceof PaymentError && e.status === 403)
    return `The Payment Service refused: ${NOT_MANAGER.charAt(0).toLowerCase()}${NOT_MANAGER.slice(1)}`;
  return e instanceof Error ? e.message : String(e);
};

/** Public plans by fee, then the private ones (deals). */
const order = (a: AdminPlan, b: AdminPlan) =>
  Number(b.public) - Number(a.public) || a.fee_cents - b.fee_cents || a.name.localeCompare(b.name);

/** The latest disk total the storage view has. */
function diskTotal(v: StorageView | null): number | null {
  for (let i = (v?.series.length ?? 0) - 1; i >= 0; i--) {
    const t = v!.series[i].total_bytes;
    if (t !== null) return t;
  }
  return null;
}

/**
 * Plans (M15, canvas e0): what customers can buy, a column per plan edited in
 * place, saved together; and the plans against the cluster's capacity.
 */
type Calls = ReturnType<typeof plansApi>;

export function Plans() {
  // The catalogue is the Payment Service's, read and changed with the
  // manager's delegation token; the console backend has no part in it.
  const pay = usePaymentApi();
  const calls = useMemo(() => (pay.api ? plansApi(pay.api) : null), [pay.api]);
  const v = usePoll<{ plans: AdminPlan[] }>(
    'plans',
    calls,
    (signal) => (calls ? calls.list(signal) : Promise.reject(new Error(pay.state))),
    60_000,
  );
  const inf = useView<InferenceView>('/inference', undefined, 60_000);
  const disk = useView<StorageView>('/storage', { days: 1 }, 300_000);
  // The cluster's selling settings (console backend): each model's capacity
  // (what its nodes serve, unless overridden), the overcommit and the disk. A
  // backend without them answers 404, and /inference and /storage stand in.
  const caps = useView<CapacitySettings>('/capacity', undefined, 300_000);
  const [dialog, setDialog] = useState<
    { kind: 'create' } | { kind: 'unpin'; plan: AdminPlan } | { kind: 'settings'; plan: AdminPlan } | null
  >(null);
  const plans = calls ? (v.data?.plans ?? null) : null;
  // The token is minted at sign-in and lasts as long as the session; a 401 is
  // one that expired or was refused, and signing in again mints another.
  const expired = v.error instanceof PaymentError && v.error.status === 401;
  const notServed = !calls || expired;
  const done = () => {
    setDialog(null);
    v.refresh();
  };

  return (
    <>
      <PageHeader
        title="Plans"
        updatedAt={v.updatedAt}
        onRefresh={notServed ? undefined : v.refresh}
        refreshing={v.loading}
        actions={
          plans && (
            <Button variant="outlined" color="secondary" onClick={() => setDialog({ kind: 'create' })}>
              Add plan
            </Button>
          )
        }
      />
      {pay.state === 'off' && (
        <NotYet why="The plan catalogue is the Payment Service's (/v1/admin/plans); set paymentUrl in this console's config.">
          this console has no Payment Service configured.
        </NotYet>
      )}
      {(pay.state === 'no-token' || expired) && (
        <NotYet why="The console changes plans with the delegation token your wallet gives the Payment Service at sign-in. Sign out and in again for a new one.">
          the wallet’s token for the Payment Service is missing or expired. Sign in again to manage plans.
        </NotYet>
      )}
      {v.error && !notServed && !plans && (
        <CouldNotRead
          what="plans"
          error={
            v.error instanceof PaymentError && v.error.status === 403
              ? {
                  source: 'Payment Service',
                  detail: NOT_MANAGER,
                }
              : v.error
          }
        />
      )}
      {!plans && !v.error && !notServed && <Loading />}
      {plans && calls && (
        <Board
          calls={calls}
          plans={plans}
          models={capacityModels(
            inf.data?.models.map((m) => ({
              model: m.model,
              bucket: m.bucket,
              version: m.version,
              ceiling: m.ceiling,
            })) ?? null,
            caps.data ?? null,
          )}
          overcommit={caps.data?.overcommit_percent ?? null}
          modelsError={caps.data ? capacityGaps(caps.data).models : inf.error}
          storage={storageFigure(caps.data ?? null, caps.data ? null : diskTotal(disk.data))}
          diskError={caps.data ? capacityGaps(caps.data).disk : disk.error}
          refresh={v.refresh}
          open={setDialog}
        />
      )}

      {calls && dialog?.kind === 'create' && (
        <CreateDialog calls={calls} onClose={() => setDialog(null)} onDone={done} />
      )}
      {calls && dialog?.kind === 'unpin' && (
        <UnpinDialog calls={calls} plan={dialog.plan} onClose={() => setDialog(null)} onDone={done} />
      )}
      {calls && dialog?.kind === 'settings' && (
        <SettingsDialog calls={calls} plan={dialog.plan} onClose={() => setDialog(null)} onDone={done} />
      )}
    </>
  );
}

function Board({
  calls,
  plans,
  models,
  modelsError,
  overcommit,
  storage,
  diskError,
  refresh,
  open,
}: {
  calls: Calls;
  plans: AdminPlan[];
  models: CapacityRow[] | null;
  modelsError: SourceError | Error | null;
  overcommit: number | null;
  storage: StorageFigure;
  diskError: SourceError | Error | null;
  refresh: () => void;
  open: (d: { kind: 'unpin' | 'settings'; plan: AdminPlan }) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // Each edited column's plan as it was when the edit began: a save checks
  // the plan has not changed since (someone else's change is not undone).
  const [bases, setBases] = useState<Record<string, AdminPlan>>({});
  const [onlyNew, setOnlyNew] = useState<Record<string, boolean>>({});
  const [sellUpTo, setSellUpTo] = useState(`${SELL_UP_TO}`);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  // One Idempotency-Key per change, held across retries of that same change
  // and dropped once it is saved: the same change made again later is a new
  // one (the Payment Service answers a repeated key as done, changing nothing).
  const keys = useRef(new Map<string, string>());
  const keyFor = (what: string) => {
    if (!keys.current.has(what)) keys.current.set(what, newKey());
    return keys.current.get(what)!;
  };
  const now = useMemo(() => new Date(), []);

  const columns = plans.filter((p) => !p.retired_at).sort(order);
  const retired = plans.filter((p) => p.retired_at);
  const draft = (p: AdminPlan) => drafts[p.id] ?? draftOf(p);
  const set = (p: AdminPlan, field: Field, value: string | boolean) => {
    setBases((b) => (b[p.id] ? b : { ...b, [p.id]: p }));
    setDrafts((d) => ({ ...d, [p.id]: { ...draft(p), [field]: value } }));
  };
  const changes = columns.map((p) => changeOf(p, draft(p)));
  const byId = Object.fromEntries(changes.map((c) => [c.plan.id, c]));
  const pending = changes.filter(dirty);
  const invalid = changes.some((c) => Object.keys(c.errors).length > 0);
  const newOnly = (c: PlanChange) => onlyNew[c.plan.id] ?? c.less;

  // The check runs on the plans as edited, so the manager sees a change's
  // effect before saving it.
  const sell = overcommit ?? (Number(sellUpTo) > 0 ? Number(sellUpTo) : SELL_UP_TO);
  const edited = plans.map((p) => {
    const c = byId[p.id];
    return c?.terms ? { ...p, ...c.terms } : p;
  });
  const check = models ? capacityCheck(edited, models, storage.bytes, sell) : null;
  const over = check ? [...check.models, ...(check.storage ? [check.storage] : [])].filter((l) => l.over) : [];

  const save = async () => {
    setBusy(true);
    const errors: string[] = [];
    // The plans as they are now: a column whose plan someone else changed
    // since its edit began is not saved; its edits are kept on top of theirs
    // for the manager to check and save again.
    let now: AdminPlan[] | null = null;
    try {
      now = (await calls.list()).plans;
    } catch (e) {
      errors.push(`Could not check the plans before saving: ${failure(e)}`);
    }
    const drop = (id: string) => {
      setDrafts((d) => {
        const rest = { ...d };
        delete rest[id];
        return rest;
      });
      setBases((b) => {
        const rest = { ...b };
        delete rest[id];
        return rest;
      });
    };
    for (const c of now ? pending : []) {
      const base = bases[c.plan.id] ?? c.plan;
      const fresh = now!.find((p) => p.id === c.plan.id);
      if (fresh && changedSince(base, fresh)) {
        setDrafts((d) => ({ ...d, [c.plan.id]: rebase(draft(c.plan), base, fresh) }));
        setBases((b) => ({ ...b, [c.plan.id]: fresh }));
        errors.push(
          `${c.plan.name}: changed by someone else since you began editing it. Your edits are kept on top of theirs; check them and save again.`,
        );
        continue;
      }
      try {
        if (c.settings) {
          const k = `${c.plan.id}:s:${JSON.stringify(c.settings)}`;
          await calls.update(c.plan.id, c.settings, keyFor(k));
          keys.current.delete(k);
        }
        if (c.terms) {
          const applyTo = newOnly(c) ? 'new_accounts' : 'all';
          const k = `${c.plan.id}:v:${applyTo}:${JSON.stringify(c.terms)}`;
          await calls.publish(c.plan.id, c.terms, applyTo, keyFor(k));
          keys.current.delete(k);
        }
        drop(c.plan.id);
      } catch (e) {
        errors.push(`${c.plan.name}: ${failure(e)}`);
      }
    }
    setFailed(errors);
    setBusy(false);
    refresh();
  };

  return (
    <Stack spacing={2}>
      {pending.length > 0 && (
        <Box
          role="status"
          sx={{
            border: `1px solid ${color.primary}`,
            backgroundColor: color.primaryTint,
            borderRadius: '12px',
            padding: '12px 16px',
          }}
        >
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} justifyContent="space-between">
            <Box minWidth={0}>
              <Typography sx={{ fontSize: 14, fontWeight: 700 }}>
                {pending.reduce((n, c) => n + c.lines.length, 0) === 1
                  ? '1 unsaved change'
                  : `${pending.reduce((n, c) => n + c.lines.length, 0)} unsaved changes`}
                :{' '}
                <Box component="span" sx={{ fontWeight: 400 }}>
                  {pending.flatMap((c) => c.lines).join('; ')}.
                </Box>
              </Typography>
              {pending
                .flatMap((c) => (c.terms ? [{ ...c, terms: c.terms }] : []))
                .map((c) => (
                  <Box key={c.plan.id} sx={{ marginTop: 0.5 }}>
                    <Typography sx={{ ...text.secondary }}>
                      {publishImpact(c.plan, newOnly(c) ? 'new_accounts' : 'all', now, c.terms).join(' ')}
                    </Typography>
                    {holders(c.plan) > 0 && (
                      <FormControlLabel
                        sx={{ '& .MuiFormControlLabel-label': { fontSize: 13 } }}
                        control={
                          <Checkbox
                            size="small"
                            checked={newOnly(c)}
                            onChange={(e) => setOnlyNew((o) => ({ ...o, [c.plan.id]: e.target.checked }))}
                          />
                        }
                        label={`Only accounts that take ${c.plan.name} from now${c.less ? ' (it costs more or gives less: tell the accounts on it before you move them)' : ''}`}
                      />
                    )}
                  </Box>
                ))}
              {invalid && (
                <Typography sx={{ fontSize: 13, color: color.danger, marginTop: 0.5 }}>
                  Fix the fields in red first.
                </Typography>
              )}
            </Box>
            <Stack direction="row" spacing={1} alignItems="flex-start" flexShrink={0}>
              <Button
                variant="outlined"
                color="secondary"
                disabled={busy}
                onClick={() => {
                  setDrafts({});
                  setOnlyNew({});
                  setFailed([]);
                }}
              >
                Discard
              </Button>
              <LoadingButton variant="contained" loading={busy} disabled={invalid} onClick={save}>
                Save plans
              </LoadingButton>
            </Stack>
          </Stack>
        </Box>
      )}
      {failed.length > 0 && (
        <Alert severity="error" onClose={() => setFailed([])}>
          {failed.join(' · ')}
        </Alert>
      )}
      {over.length > 0 && (
        <Alert severity="warning">
          The plans sell more than {sell}% of {over.map((l) => `${l.name} (${Math.round(l.share!)}%)`).join(', ')}. A
          check, not a rule: nothing is refused.
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 340px' }, gap: 2 }}>
        <Panel flush>
          <Catalogue columns={columns} byId={byId} draft={draft} set={set} check={check} open={open} />
          <Box sx={{ padding: '12px 22px 16px', borderTop: hairline }}>
            <Typography sx={{ ...text.caption, color: color.textSecondary }}>
              Leave a field empty to keep it out of the plan; the Developer Console hides that line. Every plan pays per
              use at the cluster’s prices. A new fee or included use reaches the accounts on a plan at their next fee,
              on the 1st; new limits reach them at once. Accounts that take it from now get it all at once.
            </Typography>
            <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: 0.5 }}>
              The inference gateway applies the whole account’s number once it counts requests per account; until then
              it limits per bucket and model.
            </Typography>
            {retired.length > 0 && (
              <Typography sx={{ ...text.caption, color: color.textSecondary, marginTop: 1 }}>
                Retired:{' '}
                {retired.map((p, i) => (
                  <Fragment key={p.id}>
                    {i > 0 && ', '}
                    <Box
                      component="button"
                      onClick={() => open({ kind: 'settings', plan: p })}
                      sx={{ all: 'unset', cursor: 'pointer', color: color.primary }}
                    >
                      {p.name}
                    </Box>{' '}
                    ({num(holders(p), 0)} on it)
                  </Fragment>
                ))}
              </Typography>
            )}
          </Box>
        </Panel>
        <CapacityPanel
          check={check}
          modelsError={modelsError}
          diskError={diskError}
          storage={storage}
          rows={new Map((models ?? []).map((m) => [m.model, m]))}
          overcommit={overcommit}
          sellUpTo={sellUpTo}
          setSellUpTo={setSellUpTo}
          sell={sell}
        />
      </Box>
    </Stack>
  );
}

/** One editable cell. */
function Cell({
  value,
  onChange,
  changed,
  error,
  placeholder,
  prefix,
  suffix,
  label,
  width = 120,
  align = 'right',
}: {
  value: string;
  onChange: (v: string) => void;
  changed: boolean;
  error?: string;
  placeholder: string;
  prefix?: string;
  suffix?: string;
  label: string;
  width?: number;
  align?: 'left' | 'right';
}) {
  return (
    <Tooltip title={error ?? ''} open={error ? undefined : false}>
      <TextField
        size="small"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        error={!!error}
        inputProps={{ 'aria-label': label, style: { textAlign: align } }}
        InputProps={{
          startAdornment: prefix ? <Box sx={{ color: color.textTertiary, marginRight: 0.5 }}>{prefix}</Box> : null,
          endAdornment: suffix ? <Box sx={{ color: color.textTertiary, marginLeft: 0.5 }}>{suffix}</Box> : null,
        }}
        sx={{
          width,
          '& .MuiOutlinedInput-root': { fontSize: 14, backgroundColor: color.surface },
          ...(changed && !error && { '& fieldset': { borderColor: `${color.primary} !important`, borderWidth: 2 } }),
        }}
      />
    </Tooltip>
  );
}

function Catalogue({
  columns,
  byId,
  draft,
  set,
  check,
  open,
}: {
  columns: AdminPlan[];
  byId: Record<string, PlanChange>;
  draft: (p: AdminPlan) => Draft;
  set: (p: AdminPlan, field: Field, value: string | boolean) => void;
  check: CapacityCheck | null;
  open: (d: { kind: 'unpin' | 'settings'; plan: AdminPlan }) => void;
}) {
  const row = (label: string, caption: string, cell: (p: AdminPlan) => ReactNode) => (
    <TableRow>
      <TableCell sx={{ verticalAlign: 'top' }}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>{label}</Typography>
        <Typography sx={{ ...text.caption, color: color.textTertiary, maxWidth: 160 }}>{caption}</Typography>
      </TableCell>
      {columns.map((p) => (
        <TableCell key={p.id} align="right" sx={{ verticalAlign: 'top' }}>
          {cell(p)}
        </TableCell>
      ))}
    </TableRow>
  );
  const section = (label: string) => (
    <TableRow>
      <TableCell colSpan={columns.length + 1} sx={{ paddingTop: '14px !important' }}>
        <Typography sx={{ ...text.label, color: color.textSecondary }}>{label}</Typography>
      </TableCell>
    </TableRow>
  );
  const field =
    (f: Exclude<Field, 'offered'>, label: string, placeholder: string, prefix?: string, suffix?: string) =>
    (p: AdminPlan) => {
      const d = draft(p);
      return (
        <Cell
          label={`${p.name} ${label}`}
          value={d[f]}
          onChange={(v) => set(p, f, v)}
          changed={d[f] !== draftOf(p)[f]}
          error={byId[p.id]?.errors[f]}
          placeholder={placeholder}
          prefix={prefix}
          suffix={suffix}
        />
      );
    };
  const otherModels = (p: AdminPlan) =>
    Object.entries(p.limits.inference?.models ?? {})
      .filter(([m]) => m !== '*')
      .map(([m, l]) => `${m}: ${l.maxInFlight}`);

  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table
        size="small"
        sx={{
          '& td, & th': { borderColor: color.grid, paddingTop: '8px', paddingBottom: '8px' },
          '& td:first-of-type, & th:first-of-type': { paddingLeft: '22px', minWidth: 170 },
          '& td:last-of-type, & th:last-of-type': { paddingRight: '22px' },
        }}
      >
        <TableHead>
          <TableRow sx={{ backgroundColor: color.inset }}>
            <TableCell sx={{ verticalAlign: 'bottom' }}>
              <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>What customers can buy</Typography>
            </TableCell>
            {columns.map((p) => (
              <TableCell key={p.id} align="right" sx={{ verticalAlign: 'bottom', minWidth: 140 }}>
                <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="flex-end">
                  {p.default && (
                    <Pill title="Every account with no plan of its own is on it, and every new account starts on it.">
                      Default
                    </Pill>
                  )}
                  <Typography sx={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap' }}>{p.name}</Typography>
                  <Tooltip title={`${p.name}: name, retire`}>
                    <IconButton
                      size="small"
                      aria-label={`${p.name} settings`}
                      onClick={() => open({ kind: 'settings', plan: p })}
                    >
                      <TuneOutlined sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                </Stack>
                <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                  {p.public ? 'public' : 'a deal, not offered'} · version {p.version}
                </Typography>
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {section('Price')}
          {row('Monthly fee', 'charged on the 1st, prorated in the first month', field('fee', 'monthly fee', '0', '$'))}
          {row('Included use', 'spent before the balance, any service', field('included', 'included use', 'none', '$'))}
          {section('Limits, for the whole account')}
          {row(
            'Inference',
            'requests at once, all models together',
            field('inference', 'requests at once', 'no limit'),
          )}
          {row('On one model', 'a cap on each model, under the whole account’s', (p) => (
            <Stack alignItems="flex-end">
              {field('perModel', 'at most on one model', 'no cap')(p)}
              {otherModels(p).length > 0 && (
                <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: 0.5 }}>
                  {otherModels(p).join(' · ')} · set when the plan was created, not changed here
                </Typography>
              )}
            </Stack>
          ))}
          {row('Storage', 'quota', field('storage', 'storage', 'not in plan', undefined, 'GB'))}
          {row('Delivery', 'a month', field('delivery', 'delivery', 'not in plan', undefined, 'GB'))}
          {section('Selling')}
          {row('Shown in the Developer Console', 'a deal is not; it shows “Talk to us” when it has an address', (p) => {
            const d = draft(p);
            const offer = (
              <FormControlLabel
                labelPlacement="end"
                sx={{
                  marginRight: 0,
                  '& .MuiFormControlLabel-label': { fontSize: 13 },
                  ...(d.offered !== p.public && { color: color.primary }),
                }}
                control={
                  <Checkbox size="small" checked={d.offered} onChange={(e) => set(p, 'offered', e.target.checked)} />
                }
                label="On sale"
              />
            );
            if (d.offered) return offer;
            return (
              <Stack alignItems="flex-end">
                {offer}
                <Cell
                  label={`${p.name} contact`}
                  value={d.contact}
                  onChange={(v) => set(p, 'contact', v)}
                  changed={d.contact !== draftOf(p).contact}
                  error={byId[p.id]?.errors.contact}
                  placeholder="cluster team email"
                  width={200}
                  align="left"
                />
                <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: 0.5 }}>
                  where “Talk to us” goes
                </Typography>
              </Stack>
            );
          })}
          {row('Sell up to', 'subscriptions; then the plan shows sold out', (p) => {
            const d = draft(p);
            const fits = check?.fits[p.id];
            const cap = d.cap.trim() && /^\d+$/.test(d.cap.trim()) ? Number(d.cap) : null;
            const short = fits && cap !== null && cap - holders(p) > fits.n;
            return (
              <Stack alignItems="flex-end">
                {field('cap', 'sell up to', 'no limit')(p)}
                <Typography
                  sx={{
                    ...text.caption,
                    marginTop: 0.5,
                    color: short ? color.warning : color.textTertiary,
                    maxWidth: 140,
                  }}
                >
                  {!counted(p) ? 'best effort, not counted' : fits ? `fits ${num(fits.n, 0)} more: ${fits.by}` : ''}
                </Typography>
              </Stack>
            );
          })}
          {row('Customers on it', 'everyone with no plan of their own is on the default', (p) => (
            <Stack alignItems="flex-end">
              <Typography sx={{ fontSize: 14, fontWeight: 700 }}>{num(holders(p), 0)}</Typography>
              {p.default && (
                <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                  {num(p.default_accounts, 0)} by default
                </Typography>
              )}
              {p.pinned > 0 && (
                <Box
                  component="button"
                  onClick={() => open({ kind: 'unpin', plan: p })}
                  sx={{ all: 'unset', cursor: 'pointer', ...text.caption, color: color.primary }}
                >
                  {num(p.pinned, 0)} on older terms · Move
                </Box>
              )}
            </Stack>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

/** A load against capacity: the fill, and the sell-up-to mark. */
function Bar({ load, sell }: { load: Load; sell: number }) {
  const scale = Math.max(200, load.share ?? 0);
  return (
    <Box sx={{ position: 'relative', height: 6, borderRadius: 3, backgroundColor: color.grid, marginTop: '6px' }}>
      <Box
        sx={{
          position: 'absolute',
          inset: 0,
          width: `${Math.min(100, ((load.share ?? 0) / scale) * 100)}%`,
          borderRadius: 3,
          backgroundColor: load.over ? color.warning : color.primary,
        }}
      />
      <Box
        aria-hidden
        sx={{
          position: 'absolute',
          top: -3,
          left: `${(sell / scale) * 100}%`,
          width: 2,
          height: 12,
          backgroundColor: color.text,
        }}
      />
    </Box>
  );
}

function CapacityPanel({
  check,
  modelsError,
  diskError,
  storage,
  rows,
  overcommit,
  sellUpTo,
  setSellUpTo,
  sell,
}: {
  check: CapacityCheck | null;
  modelsError: SourceError | Error | null;
  diskError: SourceError | Error | null;
  storage: StorageFigure;
  rows: Map<string, CapacityRow>;
  overcommit: number | null;
  sellUpTo: string;
  setSellUpTo: (v: string) => void;
  sell: number;
}) {
  const figure = (l: Load, unit?: (n: number) => string) =>
    l.capacity === null
      ? 'capacity not known'
      : `${unit ? unit(l.sold) : num(l.sold, 0)} of ${unit ? unit(l.capacity) : num(l.capacity, 0)} · ${Math.round(l.share!)}%`;
  // Where a model's capacity comes from: what its nodes serve, or the
  // manager's setting in the console backend (with the nodes' figure beside).
  const origin = (r: CapacityRow | undefined) =>
    !r
      ? null
      : r.source === 'setting'
        ? r.served === false
          ? 'set in the console backend · no node serves this model'
          : `set in the console backend${r.nodes !== null ? ` · nodes serve ${num(r.nodes, 0)}` : ''}`
        : r.capacity === null
          ? 'no ready node reports a ceiling'
          : 'what its ready nodes serve now';
  const gb = (n: number) => bytes(n * 1e9);
  return (
    <Panel
      title="Against the cluster’s capacity"
      subtitle="If every paying customer ran all they may on one model at once. Free is best effort and not counted. A check, not a rule."
    >
      <Stack spacing={2}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ padding: '8px 10px', borderRadius: '10px', backgroundColor: color.inset }}
        >
          <Box>
            <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>Sell up to</Typography>
            <Typography sx={{ ...text.caption, color: color.textTertiary }}>
              {overcommit !== null
                ? 'of capacity, set in the console backend; the black mark on each bar'
                : 'of capacity; the black mark on each bar (not saved: the console backend has no setting)'}
            </Typography>
          </Box>
          {overcommit !== null ? (
            <Typography sx={{ fontSize: 15, fontWeight: 700 }}>{overcommit}%</Typography>
          ) : (
            <TextField
              size="small"
              value={sellUpTo}
              onChange={(e) => setSellUpTo(e.target.value.replace(/[^\d]/g, ''))}
              inputProps={{ 'aria-label': 'Sell up to, percent of capacity', style: { textAlign: 'right' } }}
              InputProps={{ endAdornment: <Box sx={{ color: color.textTertiary, marginLeft: 0.5 }}>%</Box> }}
              sx={{ width: 90, flexShrink: 0, '& .MuiOutlinedInput-root': { backgroundColor: color.surface } }}
            />
          )}
        </Stack>
        {modelsError && !check && <CouldNotRead error={modelsError} what="model capacity" />}
        {modelsError && check && (
          <>
            <CouldNotRead error={modelsError} what="what the nodes serve" />
            <Typography sx={{ ...text.caption, color: color.textSecondary }}>
              Only the models set in the console backend are checked below.
            </Typography>
          </>
        )}
        {!modelsError && !check && <Loading />}
        {check?.models.map((m) => (
          <Box key={m.name}>
            <Stack direction="row" justifyContent="space-between" spacing={1}>
              <Typography sx={{ fontSize: 13.5, fontWeight: 600, wordBreak: 'break-all' }}>{m.name}</Typography>
              <Typography
                sx={{ fontSize: 12.5, whiteSpace: 'nowrap', color: m.over ? color.warning : color.textSecondary }}
              >
                {figure(m)}
              </Typography>
            </Stack>
            {origin(rows.get(m.name)) && (
              <Typography
                sx={{
                  ...text.caption,
                  color: rows.get(m.name)?.served === false ? color.warning : color.textTertiary,
                }}
              >
                {origin(rows.get(m.name))}
              </Typography>
            )}
            {m.capacity !== null && <Bar load={m} sell={sell} />}
          </Box>
        ))}
        {check && check.models.length === 0 && (
          <Typography sx={text.secondary}>No model is serving: nothing to check against.</Typography>
        )}
        {check && (
          <Box sx={{ borderTop: hairline, paddingTop: 1.5 }}>
            {check.storage ? (
              <>
                <Stack direction="row" justifyContent="space-between" spacing={1}>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>Storage quotas</Typography>
                  <Typography
                    sx={{
                      fontSize: 12.5,
                      whiteSpace: 'nowrap',
                      color: check.storage.over ? color.warning : color.textSecondary,
                    }}
                  >
                    {figure(check.storage, gb)}
                  </Typography>
                </Stack>
                <Bar load={check.storage} sell={sell} />
                <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: 1 }}>
                  {gb(check.storage.capacity ?? 0)} of storage {storageHow(storage)}. Quotas and capacity count the
                  bytes users upload. Delivery has no capacity figure yet.
                </Typography>
              </>
            ) : diskError ? (
              <CouldNotRead error={diskError} what="the storage capacity" />
            ) : (
              <Typography sx={text.secondary}>Reading the storage capacity…</Typography>
            )}
          </Box>
        )}
        {check && check.unlimited.length > 0 && (
          <Typography sx={{ ...text.caption, color: color.textSecondary }}>
            Not counted where they set no limit: {check.unlimited.join(', ')} leave
            {check.unlimited.length === 1 ? 's' : ''} a served model with no inference limit, so add
            {check.unlimited.length === 1 ? 's' : ''} nothing on it here.
          </Typography>
        )}
        <Typography sx={{ ...text.caption, color: color.textSecondary }}>
          Not counted yet: accounts with limits of their own (a deal agreed one to one) count here at their plan’s
          limits, not their own, so a Custom deal is not free headroom.
        </Typography>
      </Stack>
    </Panel>
  );
}

function DialogFrame({
  title,
  onClose,
  children,
  actions,
  busy,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions: ReactNode;
  busy?: boolean;
}) {
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ paddingBottom: 1 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          {title}
          <IconButton size="small" aria-label="Close" onClick={onClose} disabled={busy}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent>{children}</DialogContent>
      <DialogActions sx={{ padding: '8px 24px 20px' }}>{actions}</DialogActions>
    </Dialog>
  );
}

/** The plan's terms: fee, included use, requests at once per model, storage, delivery. */
function TermsFields({ form, set, errors }: { form: TermsForm; set: (f: TermsForm) => void; errors: FormErrors }) {
  const field = (key: 'fee' | 'included' | 'storage' | 'delivery', label: string, help: string, adorn?: string) => (
    <TextField
      size="small"
      label={label}
      value={form[key]}
      onChange={(e) => set({ ...form, [key]: e.target.value })}
      error={!!errors[key]}
      helperText={errors[key] ?? help}
      InputProps={adorn ? { startAdornment: <Box sx={{ marginRight: 0.5 }}>{adorn}</Box> } : undefined}
      fullWidth
    />
  );
  const setModel = (i: number, m: { pattern: string; max: string }) =>
    set({ ...form, models: form.models.map((x, j) => (j === i ? m : x)) });
  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        {field('fee', 'Monthly fee', 'Charged on the 1st; 0 for a free plan.', '$')}
        {field('included', 'Included use a month', 'Credited when the fee is paid.', '$')}
      </Stack>
      <TextField
        size="small"
        label="Requests at once, all models together"
        value={form.atOnce}
        onChange={(e) => set({ ...form, atOnce: e.target.value })}
        error={!!errors.atOnce}
        helperText={errors.atOnce ?? 'For the whole account, across its models and keys. Blank: no limit.'}
        fullWidth
      />
      <Box>
        <Typography sx={{ ...text.label, marginBottom: 1 }}>A cap per model (optional)</Typography>
        <Stack spacing={1}>
          {form.models.map((m, i) => (
            <Stack key={i} direction="row" spacing={1} alignItems="flex-start">
              <TextField
                size="small"
                label="Model"
                value={m.pattern}
                onChange={(e) => setModel(i, { ...m, pattern: e.target.value })}
                error={!!errors[`model${i}`]}
                helperText={errors[`model${i}`] ?? (m.pattern === '*' ? 'Every other model' : ' ')}
                sx={{ flex: 2 }}
              />
              <TextField
                size="small"
                label="At once"
                value={m.max}
                onChange={(e) => setModel(i, { ...m, max: e.target.value })}
                error={!!errors[`model${i}`]}
                helperText=" "
                sx={{ flex: 1 }}
              />
              <IconButton
                aria-label={`Remove ${m.pattern || 'this model'}`}
                onClick={() => set({ ...form, models: form.models.filter((_, j) => j !== i) })}
                sx={{ marginTop: '4px' }}
              >
                <DeleteOutline sx={{ fontSize: 18 }} />
              </IconButton>
            </Stack>
          ))}
        </Stack>
        <Button
          size="small"
          variant="text"
          startIcon={<Add />}
          onClick={() => set({ ...form, models: [...form.models, { pattern: '', max: '' }] })}
        >
          Add a model cap
        </Button>
      </Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        {field('storage', 'Storage, GB', 'Blank: no limit.')}
        {field('delivery', 'Delivery a month, GB', 'Blank: no limit.')}
      </Stack>
    </Stack>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <Box
      component="dl"
      sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.75, margin: 0 }}
    >
      {rows.map(([k, val]) => (
        <Box key={k} sx={{ display: 'contents' }}>
          <Box component="dt" sx={{ ...text.secondary }}>
            {k}
          </Box>
          <Box component="dd" sx={{ margin: 0, fontSize: 14 }}>
            {val}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** A new plan: the form, then a summary. One Idempotency-Key per dialog, held across retries. */
function CreateDialog({ calls, onClose, onDone }: { calls: Calls; onClose: () => void; onDone: () => void }) {
  const key = useMemo(newKey, []);
  const [form, setForm] = useState<TermsForm>(emptyTerms);
  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [offered, setOffered] = useState(true);
  const [cap, setCap] = useState('');
  const [errors, setErrors] = useState<FormErrors & { name?: string; id?: string; cap?: string }>({});
  const [terms, setTerms] = useState<PlanTerms | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const planId = idTouched ? id : idFromName(name);
  const review = () => {
    const r = termsFromForm(form);
    const errs: typeof errors = 'errors' in r ? { ...r.errors } : {};
    if (!name.trim()) errs.name = 'Name the plan.';
    if (!PLAN_ID.test(planId)) errs.id = 'Lower-case letters, digits, - or _, starting with a letter.';
    if (cap.trim() && !/^\d+$/.test(cap.trim())) errs.cap = 'A whole number, or blank for no limit.';
    setErrors(errs);
    if (Object.keys(errs).length || !('terms' in r)) return;
    setTerms(r.terms);
  };

  const submit = async () => {
    if (!terms) return;
    setBusy(true);
    setFailed(null);
    try {
      await calls.create(
        { id: planId, name: name.trim(), public: offered, for_sale: cap.trim() ? Number(cap) : null, terms },
        key,
      );
      onDone();
    } catch (e) {
      setFailed(failure(e));
      setBusy(false);
    }
  };

  if (terms) {
    return (
      <DialogFrame
        title="Add plan"
        onClose={onClose}
        busy={busy}
        actions={
          <>
            <Button variant="outlined" color="secondary" onClick={() => setTerms(null)} disabled={busy}>
              Back
            </Button>
            <LoadingButton variant="contained" onClick={submit} loading={busy}>
              Add plan
            </LoadingButton>
          </>
        }
      >
        <Stack spacing={2}>
          <Rows
            rows={[
              ['Plan', `${name.trim()} (${planId})`],
              ['Monthly fee', feeLabel(terms)],
              ['Included use', terms.included_cents ? `${usd(terms.included_cents)} a month` : 'None'],
              ['Limits', limitLines(terms.limits).join(' · ') || 'No limits'],
              ['Shown', offered ? 'In the Developer Console' : 'No: a deal, agreed one to one'],
              ['Sell up to', cap.trim() ? `${cap.trim()} subscriptions` : 'No limit'],
            ]}
          />
          {failed && <Alert severity="error">{failed}</Alert>}
        </Stack>
      </DialogFrame>
    );
  }

  return (
    <DialogFrame
      title="Add plan"
      onClose={onClose}
      actions={
        <>
          <Button variant="outlined" color="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="contained" onClick={review}>
            Review
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ paddingTop: 1 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            size="small"
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={!!errors.name}
            helperText={errors.name ?? 'As customers see it.'}
            fullWidth
            autoFocus
          />
          <TextField
            size="small"
            label="Id"
            value={planId}
            onChange={(e) => {
              setIdTouched(true);
              setId(e.target.value);
            }}
            error={!!errors.id}
            helperText={errors.id ?? 'Fixed once created.'}
            fullWidth
          />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="flex-start">
          <FormControlLabel
            control={<Checkbox size="small" checked={offered} onChange={(e) => setOffered(e.target.checked)} />}
            label="Show it in the Developer Console"
            sx={{ flex: 1 }}
          />
          <TextField
            size="small"
            label="Sell up to"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
            error={!!errors.cap}
            helperText={errors.cap ?? 'Blank: no limit.'}
            sx={{ flex: 1 }}
          />
        </Stack>
        <TermsFields form={form} set={setForm} errors={errors} />
      </Stack>
    </DialogFrame>
  );
}

/** Moves the accounts pinned to an older version onto the current one, at their next fee. */
function UnpinDialog({
  calls,
  plan,
  onClose,
  onDone,
}: {
  calls: Calls;
  plan: AdminPlan;
  onClose: () => void;
  onDone: () => void;
}) {
  const key = useMemo(newKey, []);
  const now = useMemo(() => new Date(), []);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await calls.unpin(plan.id, key);
      onDone();
    } catch (e) {
      setFailed(failure(e));
      setBusy(false);
    }
  };
  return (
    <DialogFrame
      title={`Move ${plan.name}’s accounts to its current terms`}
      onClose={onClose}
      busy={busy}
      actions={
        <>
          <Button variant="outlined" color="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <LoadingButton variant="contained" onClick={submit} loading={busy}>
            Move {plan.pinned} {plan.pinned === 1 ? 'account' : 'accounts'}
          </LoadingButton>
        </>
      }
    >
      <Stack spacing={2}>
        <Typography sx={{ fontSize: 14 }}>{unpinImpact(plan, now)}</Typography>
        <Rows
          rows={[
            ['Version ' + plan.version, `${feeLabel(plan)} · ${limitLines(plan.limits).join(' · ') || 'no limits'}`],
          ]}
        />
        {failed && <Alert severity="error">{failed}</Alert>}
      </Stack>
    </DialogFrame>
  );
}

/** A plan's name and retirement; its terms, offer and cap are edited in its column. */
function SettingsDialog({
  calls,
  plan,
  onClose,
  onDone,
}: {
  calls: Calls;
  plan: AdminPlan;
  onClose: () => void;
  onDone: () => void;
}) {
  const key = useMemo(newKey, []);
  // Retiring anyway is another request (force): its own key.
  const forceKey = useMemo(newKey, []);
  const [name, setName] = useState(plan.name);
  const [retired, setRetired] = useState(!!plan.retired_at);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // The service refused to retire a plan accounts are on (409 plan_in_use):
  // the manager confirms, and it is sent again with force.
  const [inUse, setInUse] = useState(false);

  const submit = async (force = false) => {
    if (!name.trim()) return setError('Name the plan.');
    setError(null);
    const ch: PlanSettings = {};
    if (name.trim() !== plan.name) ch.name = name.trim();
    if (retired !== !!plan.retired_at) ch.retired = retired;
    if (Object.keys(ch).length === 0) return onClose();
    if (force && ch.retired) ch.force = true;
    setBusy(true);
    setFailed(null);
    try {
      await calls.update(plan.id, ch, ch.force ? forceKey : key);
      onDone();
    } catch (e) {
      if (!force && ch.retired && e instanceof PaymentError && e.code === 'plan_in_use') setInUse(true);
      else setFailed(failure(e));
      setBusy(false);
    }
  };
  return (
    <DialogFrame
      title={`${plan.name} settings`}
      onClose={onClose}
      busy={busy}
      actions={
        <>
          <Button variant="outlined" color="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {inUse ? (
            <LoadingButton variant="contained" color="warning" onClick={() => submit(true)} loading={busy}>
              Retire anyway
            </LoadingButton>
          ) : (
            <LoadingButton variant="contained" onClick={() => submit()} loading={busy}>
              Save
            </LoadingButton>
          )}
        </>
      }
    >
      <Stack spacing={2} sx={{ paddingTop: 1 }}>
        <TextField
          size="small"
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={!!error}
          helperText={error ?? 'As customers see it.'}
          fullWidth
        />
        <Box>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={retired}
                disabled={plan.default}
                onChange={(e) => {
                  setRetired(e.target.checked);
                  setInUse(false);
                }}
              />
            }
            label="Retired: takes no new accounts"
          />
          <Typography sx={{ ...text.caption, color: color.textTertiary, marginLeft: 4 }}>
            {plan.default
              ? 'The default plan can’t be retired: every new account starts on it.'
              : `${holders(plan) === 1 ? 'The account' : `The ${num(holders(plan), 0)} accounts`} on it keep${holders(plan) === 1 ? 's' : ''} it and its fee until they move. It leaves the Developer Console and this table.`}
          </Typography>
        </Box>
        {inUse && (
          <Alert severity="warning">
            {num(holders(plan), 0)} account{holders(plan) === 1 ? ' is' : 's are'} on it (or move to it at their
            period’s end) and keep it and its fee until they move. Retire anyway?
          </Alert>
        )}
        {failed && <Alert severity="error">{failed}</Alert>}
      </Stack>
    </DialogFrame>
  );
}
