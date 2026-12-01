import { useMemo, useState, type ReactNode } from 'react';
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
  Radio,
  RadioGroup,
  TextField,
  Tooltip,
} from '@mui/material';
import { Add, Close, DeleteOutline, TuneOutlined } from '@mui/icons-material';

import { ApiError } from '~/api/client';
import { plansApi, type AdminPlan, type ApplyTo, type PlanSettings, type PlanTerms } from '~/api/plans';
import {
  color,
  CouldNotRead,
  Figure,
  Figures,
  Loading,
  Mono,
  NotYet,
  PageHeader,
  Panel,
  Pill,
  RowsTable,
  text,
} from '~/components/ui';
import { num } from '~/format';
import { useView } from '~/hooks/useView';
import { useSession } from '~/session/SessionProvider';

import {
  emptyTerms,
  feeLabel,
  formFromTerms,
  givesLess,
  holders,
  idFromName,
  limitLines,
  PLAN_ID,
  planStatus,
  publishImpact,
  seats,
  termsDiff,
  termsFromForm,
  unpinImpact,
  usd,
  type FormErrors,
  type TermsForm,
} from './plansModel';

const newKey = () => crypto.randomUUID();

const failure = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Plans (M15): the cluster's plan catalogue as its manager runs it. A change
 * is never an edit: it publishes the plan's next version, and the manager
 * chooses whether the accounts on it follow or keep the version they have.
 */
export function Plans() {
  const v = useView<{ plans: AdminPlan[] }>('/plans', undefined, 60_000);
  const [dialog, setDialog] = useState<
    | { kind: 'create' }
    | { kind: 'publish'; plan: AdminPlan }
    | { kind: 'unpin'; plan: AdminPlan }
    | { kind: 'settings'; plan: AdminPlan }
    | null
  >(null);
  const plans = v.data?.plans ?? null;
  const notServed = v.error instanceof ApiError && v.error.status === 404;
  const done = () => {
    setDialog(null);
    v.refresh();
  };

  return (
    <>
      <PageHeader
        title="Plans"
        subtitle="What accounts on this cluster pay each month, what that includes and what they may run. A change publishes the plan’s next version."
        updatedAt={v.updatedAt}
        onRefresh={notServed ? undefined : v.refresh}
        refreshing={v.loading}
        actions={
          plans && (
            <Button variant="contained" startIcon={<Add />} onClick={() => setDialog({ kind: 'create' })}>
              New plan
            </Button>
          )
        }
      />
      {notServed && (
        <NotYet why="The console backend needs routes that pass the cluster manager's calls to the Payment Service's plan catalogue (/v1/admin/plans).">
          the console backend doesn’t serve the plan catalogue yet.
        </NotYet>
      )}
      {v.error && !notServed && !plans && <CouldNotRead error={v.error} what="plans" />}
      {!plans && !v.error && <Loading />}
      {plans && <Catalogue plans={plans} open={setDialog} />}

      {dialog?.kind === 'create' && <PlanDialog onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'publish' && <PlanDialog plan={dialog.plan} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'unpin' && <UnpinDialog plan={dialog.plan} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'settings' && (
        <SettingsDialog plan={dialog.plan} onClose={() => setDialog(null)} onDone={done} />
      )}
    </>
  );
}

function Catalogue({
  plans,
  open,
}: {
  plans: AdminPlan[];
  open: (d: { kind: 'publish' | 'unpin' | 'settings'; plan: AdminPlan }) => void;
}) {
  const onSale = plans.filter((p) => planStatus(p).label === 'On sale').length;
  const accounts = plans.reduce((n, p) => n + holders(p), 0);
  const byDefault = plans.find((p) => p.default);
  const pinned = plans.reduce((n, p) => n + p.pinned, 0);
  return (
    <Stack spacing={2}>
      <Figures columns={3}>
        <Figure label="Plans on sale" value={num(onSale, 0)} sub={`of ${num(plans.length, 0)} in the catalogue`} />
        <Figure
          label="Accounts"
          value={num(accounts, 0)}
          sub={
            byDefault
              ? `${num(byDefault.default_accounts, 0)} on ${byDefault.name} without choosing a plan`
              : 'on the plans below'
          }
        />
        <Figure
          label="Pinned to an older version"
          value={num(pinned, 0)}
          sub={pinned ? 'they keep the terms they took' : 'every account follows its plan'}
        />
      </Figures>
      <Panel flush title="Every plan" subtitle="At its current version. Accounts pinned to an older one keep theirs.">
        <RowsTable
          rows={plans}
          rowKey={(p) => p.id}
          empty="No plans yet: every account is on the cluster's default plan."
          columns={[
            {
              label: 'Plan',
              render: (p) => (
                <Stack>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ whiteSpace: 'nowrap' }}>
                    <b>{p.name}</b>
                    {p.default && (
                      <Pill title="Every account with no plan of its own is on it, and every new account starts on it.">
                        Default
                      </Pill>
                    )}
                  </Stack>
                  <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                    <Mono>{p.id}</Mono> · version {p.version}
                  </Typography>
                </Stack>
              ),
            },
            {
              label: 'Status',
              render: (p) => {
                const s = planStatus(p);
                return (
                  <Pill tone={s.tone} title={s.why}>
                    {s.label}
                  </Pill>
                );
              },
            },
            { label: 'Fee', align: 'right', render: (p) => <Box sx={{ whiteSpace: 'nowrap' }}>{feeLabel(p)}</Box> },
            {
              label: 'Included',
              align: 'right',
              render: (p) => (
                <Box sx={{ whiteSpace: 'nowrap' }}>{p.included_cents ? `${usd(p.included_cents)} a month` : '—'}</Box>
              ),
            },
            {
              label: 'Limits',
              render: (p) => {
                const ls = limitLines(p.limits);
                return ls.length ? (
                  <Stack sx={{ minWidth: 170 }}>
                    {ls.map((l) => (
                      <span key={l}>{l}</span>
                    ))}
                  </Stack>
                ) : (
                  <span style={{ color: color.textTertiary }}>No limits</span>
                );
              },
            },
            {
              label: (
                <Tooltip title="Accounts on the plan now, against its cap. The default plan counts the accounts on it without choosing it, as sign-up does.">
                  <span>Accounts</span>
                </Tooltip>
              ),
              align: 'right',
              render: (p) => (
                <Stack alignItems="flex-end" sx={{ whiteSpace: 'nowrap' }}>
                  <span>{seats(p).text}</span>
                  {p.default_accounts > 0 && (
                    <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                      {num(p.default_accounts, 0)} by default
                    </Typography>
                  )}
                  {p.pinned > 0 && (
                    <Typography sx={{ ...text.caption, color: color.textTertiary }}>{p.pinned} pinned</Typography>
                  )}
                </Stack>
              ),
            },
            {
              label: '',
              align: 'right',
              render: (p) => (
                <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ whiteSpace: 'nowrap' }}>
                  {p.pinned > 0 && !p.retired_at && (
                    <Button
                      size="small"
                      variant="text"
                      color="secondary"
                      onClick={() => open({ kind: 'unpin', plan: p })}
                    >
                      Move pinned
                    </Button>
                  )}
                  <Tooltip title="Name, offer, cap, retire">
                    <IconButton
                      size="small"
                      aria-label={`${p.name} settings`}
                      onClick={() => open({ kind: 'settings', plan: p })}
                    >
                      <TuneOutlined sx={{ fontSize: 18 }} />
                    </IconButton>
                  </Tooltip>
                  {!p.retired_at && (
                    <Button size="small" variant="outlined" onClick={() => open({ kind: 'publish', plan: p })}>
                      New version
                    </Button>
                  )}
                </Stack>
              ),
            },
          ]}
        />
      </Panel>
    </Stack>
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
      <Box>
        <Typography sx={{ ...text.label, marginBottom: 1 }}>Requests at once</Typography>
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
          Add a model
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

/**
 * A new plan (no `plan`) or a plan's next version: the form, then a confirm
 * step that says who the change reaches. One Idempotency-Key per dialog, held
 * across retries.
 */
function PlanDialog({ plan, onClose, onDone }: { plan?: AdminPlan; onClose: () => void; onDone: () => void }) {
  const { api } = useSession();
  const calls = useMemo(() => plansApi(api), [api]);
  const key = useMemo(newKey, []);
  const [form, setForm] = useState<TermsForm>(() => (plan ? formFromTerms(plan) : emptyTerms));
  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [offered, setOffered] = useState(true);
  const [cap, setCap] = useState('');
  const [applyTo, setApplyTo] = useState<ApplyTo>('all');
  const [errors, setErrors] = useState<FormErrors & { name?: string; id?: string; cap?: string }>({});
  const [terms, setTerms] = useState<PlanTerms | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const now = useMemo(() => new Date(), []);

  const planId = idTouched ? id : idFromName(name);
  const review = () => {
    const r = termsFromForm(form);
    const errs: typeof errors = 'errors' in r ? { ...r.errors } : {};
    if (!plan) {
      if (!name.trim()) errs.name = 'Name the plan.';
      if (!PLAN_ID.test(planId)) errs.id = 'Lower-case letters, digits, - or _, starting with a letter.';
      if (cap.trim() && !/^\d+$/.test(cap.trim())) errs.cap = 'A whole number, or blank for no cap.';
    }
    setErrors(errs);
    if (Object.keys(errs).length || !('terms' in r)) return;
    if (plan && termsDiff(plan, r.terms).length === 0) {
      setErrors({ fee: 'Nothing changed: a new version needs at least one different term.' });
      return;
    }
    setApplyTo(plan && givesLess(plan, r.terms) ? 'new_accounts' : 'all');
    setTerms(r.terms);
  };

  const submit = async () => {
    if (!terms) return;
    setBusy(true);
    setFailed(null);
    try {
      if (plan) await calls.publish(plan.id, terms, applyTo, key);
      else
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

  const title = plan ? `New version of ${plan.name}` : 'New plan';

  if (terms) {
    return (
      <DialogFrame
        title={title}
        onClose={onClose}
        busy={busy}
        actions={
          <>
            <Button variant="outlined" color="secondary" onClick={() => setTerms(null)} disabled={busy}>
              Back
            </Button>
            <LoadingButton variant="contained" onClick={submit} loading={busy}>
              {plan ? `Publish version ${plan.version + 1}` : 'Create plan'}
            </LoadingButton>
          </>
        }
      >
        <Stack spacing={2}>
          {plan ? (
            <>
              <Rows rows={termsDiff(plan, terms).map((d) => [d.what, `${d.from} → ${d.to}`])} />
              <Box>
                <Typography sx={{ ...text.label, marginBottom: 0.5 }}>Who gets it</Typography>
                {givesLess(plan, terms) && (
                  <Typography sx={{ ...text.caption, color: color.textSecondary, marginBottom: 0.5 }}>
                    It costs more or gives less, so only accounts that take it from now get it unless you choose
                    otherwise. Tell the accounts on {plan.name} before you move them with Move pinned.
                  </Typography>
                )}
                <RadioGroup value={applyTo} onChange={(e) => setApplyTo(e.target.value as ApplyTo)}>
                  <FormControlLabel value="all" control={<Radio size="small" />} label="Every account on the plan" />
                  <FormControlLabel
                    value="new_accounts"
                    control={<Radio size="small" />}
                    label="Only accounts that take it from now"
                  />
                </RadioGroup>
              </Box>
              <Box sx={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: color.inset }}>
                {publishImpact(plan, applyTo, now).map((l) => (
                  <Typography key={l} sx={{ fontSize: 13.5 }}>
                    {l}
                  </Typography>
                ))}
              </Box>
            </>
          ) : (
            <Rows
              rows={[
                ['Plan', `${name.trim()} (${planId})`],
                ['Monthly fee', feeLabel(terms)],
                ['Included use', terms.included_cents ? `${usd(terms.included_cents)} a month` : 'None'],
                ['Limits', limitLines(terms.limits).join(' · ') || 'No limits'],
                ['Offered', offered ? 'To every account in the Developer Console' : 'Only by agreement'],
                ['Cap', cap.trim() ? `${cap.trim()} accounts at most` : 'No cap'],
              ]}
            />
          )}
          {failed && <Alert severity="error">{failed}</Alert>}
        </Stack>
      </DialogFrame>
    );
  }

  return (
    <DialogFrame
      title={title}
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
        {plan ? (
          <Typography sx={text.secondary}>
            Version {plan.version + 1} of {plan.name}. Its name, whether it is offered and its cap stay as they are.
          </Typography>
        ) : (
          <>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                size="small"
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                error={!!errors.name}
                helperText={errors.name ?? 'As accounts see it.'}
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
                label="Offer it in the Developer Console"
                sx={{ flex: 1 }}
              />
              <TextField
                size="small"
                label="Accounts at most"
                value={cap}
                onChange={(e) => setCap(e.target.value)}
                error={!!errors.cap}
                helperText={errors.cap ?? 'Blank: no cap.'}
                sx={{ flex: 1 }}
              />
            </Stack>
          </>
        )}
        <TermsFields form={form} set={setForm} errors={errors} />
      </Stack>
    </DialogFrame>
  );
}

/** Moves the accounts pinned to an older version onto the current one, at their next fee. */
function UnpinDialog({ plan, onClose, onDone }: { plan: AdminPlan; onClose: () => void; onDone: () => void }) {
  const { api } = useSession();
  const calls = useMemo(() => plansApi(api), [api]);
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
      title={`Move pinned accounts on ${plan.name}`}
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

/**
 * A plan's own settings, apart from its terms: its name, whether it is
 * offered, its cap, and whether it is retired. Only what changed is sent.
 */
function SettingsDialog({ plan, onClose, onDone }: { plan: AdminPlan; onClose: () => void; onDone: () => void }) {
  const { api } = useSession();
  const calls = useMemo(() => plansApi(api), [api]);
  const key = useMemo(newKey, []);
  const [name, setName] = useState(plan.name);
  const [offered, setOffered] = useState(plan.public);
  const [cap, setCap] = useState(plan.for_sale === null ? '' : `${plan.for_sale}`);
  const [retired, setRetired] = useState(!!plan.retired_at);
  const [errors, setErrors] = useState<{ name?: string; cap?: string }>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const changes = () => {
    const out: PlanSettings = {};
    if (name.trim() !== plan.name) out.name = name.trim();
    if (offered !== plan.public) out.public = offered;
    const forSale = cap.trim() === '' ? null : Number(cap.trim());
    if (forSale !== plan.for_sale) out.for_sale = forSale;
    if (retired !== !!plan.retired_at) out.retired = retired;
    return out;
  };
  const submit = async () => {
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = 'Name the plan.';
    if (cap.trim() && !/^\d+$/.test(cap.trim())) errs.cap = 'A whole number, or blank for no cap.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const ch = changes();
    if (Object.keys(ch).length === 0) return onClose();
    setBusy(true);
    setFailed(null);
    try {
      await calls.update(plan.id, ch, key);
      onDone();
    } catch (e) {
      setFailed(failure(e));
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
          <LoadingButton variant="contained" onClick={submit} loading={busy}>
            Save
          </LoadingButton>
        </>
      }
    >
      <Stack spacing={2} sx={{ paddingTop: 1 }}>
        <Typography sx={text.secondary}>Its fee, included use and limits change only with a new version.</Typography>
        <TextField
          size="small"
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={!!errors.name}
          helperText={errors.name ?? 'As accounts see it.'}
          fullWidth
        />
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="flex-start">
          <FormControlLabel
            control={<Checkbox size="small" checked={offered} onChange={(e) => setOffered(e.target.checked)} />}
            label="Offer it in the Developer Console"
            sx={{ flex: 1 }}
          />
          <TextField
            size="small"
            label="Accounts at most"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
            error={!!errors.cap}
            helperText={
              errors.cap ??
              (plan.default
                ? 'Blank: no cap. New sign-ups stop at the cap.'
                : `Blank: no cap. ${holders(plan)} on it now.`)
            }
            sx={{ flex: 1 }}
          />
        </Stack>
        <Box>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={retired}
                disabled={plan.default}
                onChange={(e) => setRetired(e.target.checked)}
              />
            }
            label="Retired: takes no new accounts"
          />
          <Typography sx={{ ...text.caption, color: color.textTertiary, marginLeft: 4 }}>
            {plan.default
              ? 'The default plan can’t be retired: every new account starts on it.'
              : 'The accounts on it keep it. It leaves the Developer Console’s list.'}
          </Typography>
        </Box>
        {failed && <Alert severity="error">{failed}</Alert>}
      </Stack>
    </DialogFrame>
  );
}
