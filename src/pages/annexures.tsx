import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Automation, NewAnnexure, ScheduleDialog } from '../components/annexure-forms';
import { CheckField, Field, FormBox, orNull, SelectField, TextField, useForm, type Form } from '../components/form';
import { Table } from '../components/table';
import { Badge, Card, Icon, Notice, OnOff, PageHead, Ready, useToast } from '../components/ui';
import { count, date, label, pct, today } from '../format';
import { useAction, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureRules, AnnexureType, MilestoneConfig, MilestoneItem, Settings as GeneralSettings } from '../types';
import { period } from './financials';
import { KINDS } from './verifications';

/*
 * The Annexure types, and one page for everything that can be set of one: its name, its milestones (kept in the milestone
 * configurations), the rules on those milestones and the wording on the invoice. A batch that has started keeps its own copy.
 */
const TYPES: { type: string; usual: string[]; note: string }[] = [
  { type: 'COMMENCEMENT', usual: ['COMMENCEMENT'], note: 'Waits until the training has commenced.' },
  { type: 'MID_COURSE', usual: ['MID_COURSE'], note: 'Waits for a point during the course.' },
  { type: 'COMPLETION', usual: ['COMPLETION'], note: 'The training is completed.' },
  { type: 'COMPLETION_CERTIFICATION', usual: ['COMPLETION', 'CERTIFICATION'], note: 'Completed and certified.' },
  { type: 'ASSESSMENT', usual: ['ASSESSMENT'], note: 'The assessment is completed.' },
  { type: 'PLACEMENT', usual: ['PLACEMENT'], note: 'Also needs the placement percentage of the milestone.' },
  { type: 'CUSTOM', usual: [], note: 'Any other condition, in your own words.' },
];
/* The milestone types an Annexure uses, in their usual order, each with the verifications it always needs. */
export const typesOf = (rules: AnnexureRules | undefined): { type: string; always: string[] }[] =>
  TYPES.filter((t) => rules?.milestone_types[t.type]).map((t) => ({ type: t.type, always: rules!.milestone_types[t.type]! }));

const FIELDS: [token: string, label: string][] = [
  ['PROGRAM', 'Program'], ['COURSE', 'Course'], ['BATCH', 'Batch'], ['CENTRE', 'Centre'], ['ANNEXURE', 'Annexure'], ['MILESTONE_NO', 'Milestone number'], ['MILESTONE_CODE', 'Milestone code'],
  ['MILESTONE', 'Milestone name'], ['MILESTONE_DESCRIPTION', 'Milestone description'], ['PERCENTAGE', 'Share (%)'], ['DURATION', 'Course duration'],
];

/* ── The list ──────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function AnnexuresPage() {
  const can = useCan();
  const list = useLoad<AnnexureType[]>('/annexure-types');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHead
        title="Annexure Types"
        sub="The ways a batch is invoiced. Add as many as you need; open one to set its payment terms, its rules and the wording on its invoices."
        actions={
          can('annexure_config.configure') && list.data ? (
            <button type="button" className="btn" onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} /> New Annexure
            </button>
          ) : null
        }
      />
      {adding ? <NewAnnexure others={list.data ?? []} onClose={() => setAdding(false)} /> : null}
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Annexure types"
            rows={rows}
            rowKey={(a) => a.id}
            empty="There are no Annexure types."
            columns={[
              { key: 'name', label: 'Annexure', nowrap: true, cell: (a) => <Link to={`/config/annexures/${a.id}`}>{a.name}</Link> },
              { key: 'description', label: 'Description', cell: (a) => a.description ?? '–' },
              { key: 'types', label: 'Milestone types', wide: true, cell: (a) => typesOf(a.rules).map((t) => label(t.type)).join(', ') },
              { key: 'auto', label: 'Invoices', nowrap: true, cell: (a) => (<><OnOff on={a.auto_invoice} yes="Automatic" no="By hand" />{a.active_milestone_sets ? null : <small>No payment terms yet</small>}</>) },
              { key: 'batches', label: 'Batches', num: true, cell: (a) => count(a.batches) },
              { key: 'status', label: 'Status', cell: (a) => <OnOff on={a.is_active} /> },
              {
                key: 'act',
                label: 'Actions',
                cell: (a) => (
                  <Link className="btn ghost sm" to={`/config/annexures/${a.id}`}>
                    {can('annexure_config.configure') ? 'Configure' : 'View'}
                  </Link>
                ),
              },
            ]}
          />
        )}
      </Ready>
    </>
  );
}

/* ── One Annexure ──────────────────────────────────────────────────────────────────────────────────────────────────── */
export function AnnexurePage() {
  const { id } = useParams();
  const list = useLoad<AnnexureType[], { mail_configured: boolean }>('/annexure-types');
  /* Whether invoices wait for verifications at all (Company and Settings, Invoicing rules). */
  const verify = useLoad<GeneralSettings>('/settings').data?.invoice_needs_verification ?? false;
  return (
    <Ready of={list}>
      {(rows, meta) => {
        const a = rows.find((x) => x.id === id);
        return a ? <Annexure key={a.id} a={a} verify={verify} mailReady={meta?.mail_configured ?? true} put={(next) => list.put(rows.map((x) => (x.id === next.id ? next : x)))} /> : <Notice tone="error">This Annexure type does not exist.</Notice>;
      }}
    </Ready>
  );
}

function Annexure({ a, put, mailReady, verify }: { a: AnnexureType; put: (a: AnnexureType) => void; mailReady: boolean; verify: boolean }) {
  const can = useCan();
  const configs = useLoad<MilestoneConfig[]>(can('milestone_config.view', 'financial_config.view') ? '/milestone-configs' : null, { annexure_type_id: a.id });
  /* In force now or later, and the drafts being prepared. */
  const current = (configs.data ?? []).filter((s) => s.status === 'DRAFT' || (s.status === 'ACTIVE' && (!s.effective_to || s.effective_to >= today())));
  return (
    <>
      <PageHead title={a.name} sub="New batches take what is set here. A batch that is already approved keeps the milestones and rules it started with." back={{ to: '/config/annexures', label: 'Annexure Types' }} actions={<OnOff on={a.is_active} />} />
      {can('milestone_config.view', 'financial_config.view') ? (
        <Card
          title="Payment terms"
          sub="How the fee is divided into invoices, when each one is due and what it needs. Which invoice the end of a batch releases is decided here too: for a batch that comes from the other system, the completion, and whatever is counted from the end date, waits until the batch is ended there."
          actions={
            can('milestone_config.configure') ? (
              <Link className="btn ghost" to={`/config/milestones/new?annexure=${a.id}`}>
                <Icon name="plus" size={16} /> {configs.data && !current.length ? 'Set the payment terms' : 'Add for a program or course'}
              </Link>
            ) : null
          }
        >
          <Ready of={configs}>{() => (current.length ? current.map((s) => <Plan key={s.id} s={s} rules={a.rules} verify={verify} newest={!current.some((x) => x.program_id === s.program_id && x.course_id === s.course_id && x.version > s.version)} onChanged={configs.reload} />) : <p className="muted">No payment terms yet, for example 50% on the first day, 40% on the 15th day and 10% on placement. Batches of this Annexure cannot be invoiced until there are some.</p>)}</Ready>
        </Card>
      ) : null}
      <Automation a={a} put={put} may={can('annexure_config.configure')} mailReady={mailReady} />
      <Settings a={a} put={put} verify={verify} active={(configs.data ?? []).filter((s) => s.status === 'ACTIVE')} />
    </>
  );
}

export const expected = (i: MilestoneItem): string => {
  const n = (i.date_value ?? '').replace(/\.0+$/, '');
  if (i.date_method === 'PERCENT_OF_DURATION') return `After ${n}% of the duration`;
  if (i.date_method === 'DAYS_FROM_START') return `${n} days after the start date${/^\d+$/.test(n) ? ` (day ${Number(n) + 1})` : ''}`;
  if (i.date_method === 'DAYS_AFTER_PREVIOUS') return `${n} days after the invoice before it`;
  if (i.date_method === 'FIXED_DATE') return `On ${date(i.fixed_date)}`;
  if (i.date_method === 'DAYS_FROM_END') return `${n} days after the end date`;
  return label(i.date_method);
};

/* One milestone configuration as it is. The newest of its program or course can be changed: by a new version, prepared as a draft. */
function Plan({ s, rules, verify, newest, onChanged }: { s: MilestoneConfig; rules: AnnexureRules; verify: boolean; newest: boolean; onChanged: () => void }) {
  const can = useCan();
  const go = useNavigate();
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [timing, setTiming] = useState(false);
  const change = () =>
    run(async () => {
      const r = await api.post<{ id: string }>(`/milestone-configs/${s.id}/new-version`);
      toast(`${r.message}. Set the date it applies from, then activate it.`);
      go(`/config/milestones/${r.data.id}`);
    });
  return (
    <div className="item-card">
      <header>
        <div>
          <Link to={`/config/milestones/${s.id}`}>
            <b>{s.name}</b>
          </Link>{' '}
          <Badge status={s.status} />
          <p className="muted small">
            Version {s.version}, for {s.course_name ?? s.program_name ?? 'every course'}, {period(s)}
          </p>
        </div>
        {!can('milestone_config.configure') ? null : s.status === 'DRAFT' ? (
          <Link className="btn sm" to={`/config/milestones/${s.id}`}>
            Continue the draft
          </Link>
        ) : !newest ? null : (
          <div className="row-actions">
            {can('milestone_config.activate') ? (
              <button type="button" className="btn sm" onClick={() => setTiming(true)} aria-label={`Change the schedule of ${s.name}`}>
                Change schedule
              </button>
            ) : null}
            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void change()} aria-label={`Change the milestones of ${s.name}`}>
              {busy ? 'Preparing…' : 'Change milestones'}
            </button>
          </div>
        )}
      </header>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      {timing ? <ScheduleDialog s={s} onClose={() => setTiming(false)} onDone={onChanged} /> : null}
      <Table
        caption={`Milestones of ${s.name}, version ${s.version}`}
        rows={s.items}
        rowKey={(i) => String(i.sequence)}
        empty="No milestones yet."
        columns={[
          { key: 'name', label: 'Milestone', cell: (i) => (<><b>{i.code}</b> {i.name}</>) },
          { key: 'share', label: 'Share', num: true, cell: (i) => pct(i.percentage) },
          { key: 'type', label: 'Type', cell: (i) => label(i.eligibility_type) },
          { key: 'when', label: 'Invoice due', cell: expected },
          {
            key: 'needs',
            label: 'Needs',
            cell: (i) => {
              const kinds = KINDS.filter((k) => (verify || k === 'PLACEMENT') && (i.required_verifications.includes(k) || rules.milestone_types[i.eligibility_type]?.includes(k))).map(label);
              const more = [i.placement_threshold ? `Placement of at least ${pct(i.placement_threshold)}` : '', ...(verify || kinds.length ? i.required_documents.map((d) => d.label) : [])].filter(Boolean);
              return (
                <>
                  {kinds.length ? `${kinds.join(', ')} verified` : verify ? 'No verification' : 'Only its day'}
                  {more.length ? <small>{more.join(', ')}</small> : null}
                </>
              );
            },
          },
        ]}
      />
    </div>
  );
}

/* ── Name, rules and wording ───────────────────────────────────────────────────────────────────────────────────────── */
interface Values {
  name: string;
  description: string;
  is_active: boolean;
  invoice_description: string;
  first_milestone: string;
  placement_last: boolean;
  types: Record<string, string[]>;
}
const valuesOf = (a: AnnexureType): Values => ({
  name: a.name,
  description: a.description ?? '',
  is_active: a.is_active,
  invoice_description: a.invoice_description,
  first_milestone: a.rules.first_milestone ?? '',
  placement_last: a.rules.placement_last,
  types: Object.fromEntries(typesOf(a.rules).map((t) => [t.type, t.always])),
});
const rulesOf = (v: Values): AnnexureRules => ({ milestone_types: v.types, first_milestone: v.first_milestone || null, placement_last: v.placement_last });

function Settings({ a, put, active, verify }: { a: AnnexureType; put: (a: AnnexureType) => void; active: MilestoneConfig[]; verify: boolean }) {
  const may = useCan()('annexure_config.configure');
  const toast = useToast();
  const [saved, setSaved] = useState(() => valuesOf(a));
  const form = useForm<Values>(saved);
  const v = form.values;
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      try {
        const rules = JSON.stringify(rulesOf(v)) === JSON.stringify(rulesOf(saved)) ? {} : { rules: rulesOf(v) };
        const r = await api.patch<AnnexureType>(`/annexure-types/${a.id}`, { name: v.name, description: orNull(v.description), is_active: v.is_active, invoice_description: v.invoice_description, ...rules });
        form.setErrors({});
        setSaved(valuesOf(r.data));
        form.patch(valuesOf(r.data));
        put(r.data);
        toast(r.message);
      } catch (e) {
        const wrong = (e as { fields?: () => Record<string, string> }).fields?.() ?? {};
        form.setErrors(Object.fromEntries(Object.entries(wrong).map(([k, m]) => [k.startsWith('rules.milestone_types') ? 'types' : k.replace(/^rules\./, ''), m])));
        throw e;
      }
    });
  const first = [...(active.find((s) => !s.program_id && !s.course_id)?.items ?? active[0]?.items ?? [])].sort((x, y) => x.sequence - y.sequence)[0];
  return (
    <Card title="Rules and wording" sub={may ? undefined : 'You can look at these, not change them.'}>
      <FormBox
        onSubmit={save}
        error={error}
        shown={['name', 'description', 'is_active', 'invoice_description', 'rules.first_milestone', 'rules.placement_last', ...Object.keys(error?.fields() ?? {}).filter((k) => k.startsWith('rules.milestone_types'))]}
        actions={
          may ? (
            <button className="btn" disabled={busy || !dirty}>
              {busy ? 'Saving…' : dirty ? 'Save' : 'Saved'}
            </button>
          ) : null
        }
      >
        <div className="form-grid">
          <TextField form={form} name="name" label="Name" required disabled={!may} maxLength={80} />
          <div />
          <TextField form={form} name="description" label="Description" wide rows={2} disabled={!may} maxLength={1000} />
          <CheckField form={form} name="is_active" label="Active" disabled={!may} hint="A type that is switched off cannot be chosen for new batches. Batches that already use it go on." />
        </div>

        <h3>Milestone types and the verifications they always need</h3>
        <p className="muted small" style={{ marginBottom: 10 }}>
          Tick the types its milestones may be of. One milestone can ask for more verifications and documents under Milestones.
        </p>
        {verify ? null : (
          <Notice tone="info">
            Invoices do not wait for these verifications now: an invoice can be generated as soon as its day is reached. Only a placement milestone still needs its placement figures. To ask for all of them again, switch that on in <Link to="/settings?tab=rules">Company and Settings, Invoicing rules</Link>.
          </Notice>
        )}
        <TypeGrid form={form} disabled={!may} active={active} />
        {form.errors.types ? <div className="err" role="alert">{form.errors.types}</div> : null}

        <div className="form-grid" style={{ marginTop: 16 }}>
          <SelectField form={form} name="first_milestone" label="The first milestone must be" empty="Of any type" disabled={!may} options={TYPES.filter((t) => v.types[t.type]).map((t) => ({ value: t.type, label: label(t.type) }))} hint="A custom milestone may always come first." />
          <div />
          <CheckField form={form} name="placement_last" label="There is one placement milestone at most, and it comes last" disabled={!may} />
        </div>

        <h3>Wording on the invoice</h3>
        <Wording form={form} disabled={!may} first={first} />
      </FormBox>
    </Card>
  );
}

function TypeGrid({ form, disabled, active }: { form: Form<Values>; disabled: boolean; active: MilestoneConfig[] }) {
  const { types } = form.values;
  const set = (type: string, kinds: string[] | null) => {
    const { [type]: _old, ...others } = types;
    const all = kinds ? { ...others, [type]: KINDS.filter((k) => kinds.includes(k)) } : others;
    /* Always in the same order, so undoing a change is no change. */
    form.set('types', Object.fromEntries(TYPES.filter((t) => all[t.type]).map((t) => [t.type, all[t.type]!])));
  };
  return (
    <Table
      caption="Milestone types and the verifications they always need"
      pin
      rows={TYPES}
      rowKey={(t) => t.type}
      dim={(t) => !types[t.type]}
      empty=""
      columns={[
        {
          key: 'type',
          label: 'Milestone type',
          cell: (t) => {
            const used = [...new Set(active.flatMap((s) => s.items.filter((i) => i.eligibility_type === t.type).map((i) => i.code)))];
            return (
              <div className="field check">
                <label>
                  <input type="checkbox" aria-label={label(t.type)} checked={!!types[t.type]} disabled={disabled} onChange={(e) => set(t.type, e.target.checked ? t.usual : null)} />
                  <span>
                    {label(t.type)}
                    <small>
                      {t.note}
                      {used.length ? ` Used by ${used.join(', ')}.` : ''}
                    </small>
                  </span>
                </label>
              </div>
            );
          },
        },
        ...KINDS.map((k) => ({
          key: k,
          label: label(k),
          tick: true,
          cell: (t: (typeof TYPES)[number]) => {
            const kinds = types[t.type];
            /* The placement percentage comes from this verification. */
            const fixed = t.type === 'PLACEMENT' && k === 'PLACEMENT';
            return (
              <input
                type="checkbox"
                aria-label={`${label(t.type)} needs: ${label(k)}`}
                checked={!!kinds?.includes(k)}
                disabled={disabled || !kinds || fixed}
                onChange={() => set(t.type, kinds!.includes(k) ? kinds!.filter((x) => x !== k) : [...kinds!, k])}
              />
            );
          },
        })),
      ]}
    />
  );
}

function Wording({ form, disabled, first }: { form: Form<Values>; disabled: boolean; first?: MilestoneItem }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const text = form.values.invoice_description;
  const insert = (token: string) => {
    const at = box.current?.selectionStart ?? text.length;
    const end = box.current?.selectionEnd ?? at;
    form.set('invoice_description', `${text.slice(0, at)}{${token}}${text.slice(end)}`);
    const next = at + token.length + 2;
    window.setTimeout(() => {
      box.current?.focus();
      box.current?.setSelectionRange(next, next);
    });
  };
  const sample: Record<string, string> = {
    PROGRAM: 'Skill Development Programme', COURSE: 'Full Stack Development', BATCH: 'FSD-001', CENTRE: 'Sample Centre', ANNEXURE: form.values.name, MILESTONE_NO: String(first?.sequence ?? 1), MILESTONE_CODE: first?.code ?? 'M1',
    MILESTONE: first?.name ?? 'Training Commencement', MILESTONE_DESCRIPTION: first?.description ?? 'Description of the milestone', PERCENTAGE: pct(first?.percentage ?? '50').replace('%', ''), DURATION: '3 months',
  };
  return (
    <>
      <Field label="Description of service" required error={form.errors.invoice_description} hint="Used on new invoices, also of batches already running. Issued invoices keep their text. A part between two dashes is left out when it has no value, such as a batch without a centre.">
        {(a) => <textarea {...a} ref={box} className="inp" rows={2} value={text} disabled={disabled} maxLength={400} onChange={(e) => form.set('invoice_description', e.target.value)} />}
      </Field>
      {disabled ? null : (
        <div className="row-actions" style={{ marginTop: 10 }} role="group" aria-label="Insert a value">
          {FIELDS.map(([token, name]) => (
            <button key={token} type="button" className="btn ghost sm" onClick={() => insert(token)}>
              {name}
            </button>
          ))}
        </div>
      )}
      <p className="small" style={{ marginTop: 12 }}>
        <span className="muted">For example: </span>
        {text.replace(/\{([A-Z_]+)\}/g, (m, t: string) => sample[t] ?? m)}
      </p>
    </>
  );
}
