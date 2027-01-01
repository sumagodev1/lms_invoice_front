import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { NewAnnexure, ScheduleDialog } from '../components/annexure-forms';
import { AnnexureTable } from '../components/annexure-rows';
import { CannotDelete, CheckField, ConfirmDialog, Field, FormBox, TextField, useForm, type Form } from '../components/form';
import { Table } from '../components/table';
import { Badge, Card, Icon, Notice, OnOff, PageHead, Ready, useToast } from '../components/ui';
import { count, date, label, pct, today } from '../format';
import { useAction, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureRules, AnnexureType, MilestoneConfig, MilestoneItem } from '../types';
import { period } from './financials';

/*
 * The Annexure types, and one page for everything that can be set of one: its name, its milestones (kept in the milestone
 * configurations), the rules on those milestones and the wording on the invoice. A batch that has started keeps its own copy.
 */
const TYPES = ['COMMENCEMENT', 'MID_COURSE', 'COMPLETION', 'COMPLETION_CERTIFICATION', 'ASSESSMENT', 'PLACEMENT', 'CUSTOM'];
/* The milestone types an Annexure takes, in their usual order. */
export const typesOf = (rules: AnnexureRules | undefined): string[] => TYPES.filter((t) => rules?.milestone_types[t]);

const FIELDS: [token: string, label: string][] = [
  ['PROGRAM', 'Program'], ['COURSE', 'Course'], ['BATCH', 'Batch'], ['CENTRE', 'Centre'], ['ANNEXURE', 'Annexure'], ['MILESTONE_NO', 'Milestone number'], ['MILESTONE_CODE', 'Milestone code'],
  ['MILESTONE', 'Milestone name'], ['MILESTONE_DESCRIPTION', 'Milestone description'], ['PERCENTAGE', 'Share (%)'], ['DURATION', 'Course duration'],
  ['INSTALMENT', 'Instalment (1st)'], ['CONDITION', 'Condition'],
];

/* ── The list ──────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function AnnexuresPage() {
  const can = useCan();
  const list = useLoad<AnnexureType[]>('/annexure-types');
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [remove, setRemove] = useState<AnnexureType | null>(null);
  const close = () => setRemove(null);
  return (
    <>
      <PageHead
        title="Annexure Types"
        sub="The ways a batch is invoiced. Add as many as you need; open one to set its payment terms and the wording on its invoices."
        actions={
          can('annexure_config.configure') && list.data ? (
            <button type="button" className="btn" onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} /> New Annexure
            </button>
          ) : null
        }
      />
      {adding ? <NewAnnexure others={list.data ?? []} onClose={() => setAdding(false)} /> : null}
      {remove && !remove.delete_problem ? (
        <ConfirmDialog
          title={`Delete ${remove.name}?`}
          yes="Delete Annexure"
          danger
          onClose={close}
          save={async () => {
            toast((await api.del(`/annexure-types/${remove.id}`)).message);
            list.reload();
          }}
        >
          <p>Nothing uses it. Its wording and payment terms are deleted with it. This cannot be undone.</p>
        </ConfirmDialog>
      ) : null}
      {remove?.delete_problem ? (
        <CannotDelete name={remove.name} onClose={close}>
          <p>{remove.delete_problem}</p>
          <p>
            {remove.is_active
              ? 'You can switch it off instead: choose Edit and clear "Active" under "Name and wording". It can then no longer be chosen for new batches.'
              : 'It is switched off, so it cannot be chosen for new batches.'}
          </p>
        </CannotDelete>
      ) : null}
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Annexure types"
            rows={rows}
            rowKey={(a) => a.id}
            empty="There are no Annexure types."
            columns={[
              { key: 'name', label: 'Annexure', nowrap: true, cell: (a) => <Link to={`/config/annexures/${a.id}`}>{a.name}</Link> },
              { key: 'terms', label: 'Payment terms', nowrap: true, cell: (a) => (a.active_milestone_sets ? 'Set' : <span className="muted">None yet</span>) },
              { key: 'batches', label: 'Batches', num: true, cell: (a) => count(a.batches) },
              { key: 'status', label: 'Status', cell: (a) => <OnOff on={a.is_active} /> },
              {
                key: 'act',
                label: 'Actions',
                cell: (a) => (
                  <div className="row-actions">
                    <Link className="btn ghost sm" to={`/config/annexures/${a.id}`} aria-label={`${can('annexure_config.configure') ? 'Edit' : 'View'} ${a.name}`}>
                      {can('annexure_config.configure') ? 'Edit' : 'View'}
                    </Link>
                    {can('annexure_config.delete') ? (
                      <button type="button" className="btn danger sm" onClick={() => setRemove(a)} aria-label={`Delete ${a.name}`}>
                        Delete
                      </button>
                    ) : null}
                  </div>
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
  const list = useLoad<AnnexureType[]>('/annexure-types');
  return (
    <Ready of={list}>
      {(rows) => {
        const a = rows.find((x) => x.id === id);
        return a ? <Annexure key={a.id} a={a} put={(next) => list.put(rows.map((x) => (x.id === next.id ? next : x)))} /> : <Notice tone="error">This Annexure type does not exist.</Notice>;
      }}
    </Ready>
  );
}

function Annexure({ a, put }: { a: AnnexureType; put: (a: AnnexureType) => void }) {
  const can = useCan();
  const configs = useLoad<MilestoneConfig[]>(can('milestone_config.view', 'financial_config.view') ? '/milestone-configs' : null, { annexure_type_id: a.id });
  /* In force now or later, and the drafts being prepared. */
  const inUse = (s: MilestoneConfig) => s.status === 'DRAFT' || (s.status === 'ACTIVE' && (!s.effective_to || s.effective_to >= today()));
  const current = (configs.data ?? []).filter(inUse);
  const earlier = (configs.data ?? []).filter((s) => !inUse(s));
  return (
    <>
      <PageHead title={a.name} sub="New batches take what is set here. A batch that is already approved keeps the milestones it started with." back={{ to: '/config/annexures', label: 'Annexure Types' }} actions={<OnOff on={a.is_active} />} />
      <AnnexureTable a={a} />
      {can('milestone_config.view', 'financial_config.view') ? (
        <Card
          title="General payment terms"
          sub="For every batch whose row in the table has no payment terms of its own. How the fee is divided into invoices, when each one is due and what it needs. Which invoice the end of a batch releases is decided here too: for a batch that comes from the other system, the completion, and whatever is counted from the end date, waits until the batch is ended there."
          actions={
            can('milestone_config.configure') ? (
              <Link className="btn ghost" to={`/config/milestones/new?annexure=${a.id}`}>
                <Icon name="plus" size={16} /> {configs.data && !current.length ? 'Set the payment terms' : 'Add for a program or course'}
              </Link>
            ) : null
          }
        >
          <Ready of={configs}>{() => (current.length ? current.map((s) => <Plan key={s.id} s={s} newest={!current.some((x) => x.program_id === s.program_id && x.course_id === s.course_id && x.version > s.version)} onChanged={configs.reload} />) : <p className="muted">No payment terms yet, for example 50% on the first day, 40% on the 15th day and 10% on placement. Batches of this Annexure cannot be invoiced until there are some.</p>)}</Ready>
          {earlier.length ? (
            <details style={{ marginTop: 14 }}>
              <summary>Earlier versions ({count(earlier.length)})</summary>
              <ul>
                {earlier.map((s) => (
                  <li key={s.id}>
                    <Link to={`/config/milestones/${s.id}`}>
                      {s.name}, version {s.version}
                    </Link>{' '}
                    <span className="muted small">
                      for {s.course_name ?? s.program_name ?? 'every course'}, {period(s)}: {s.items.map((i) => `${i.code} ${pct(i.percentage)}`).join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </Card>
      ) : null}
      <Settings a={a} put={put} active={(configs.data ?? []).filter((s) => s.status === 'ACTIVE')} />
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
function Plan({ s, newest, onChanged }: { s: MilestoneConfig; newest: boolean; onChanged: () => void }) {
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
          { key: 'needs', label: 'Needs', cell: (i) => (i.eligibility_type === 'PLACEMENT' || i.required_verifications.includes('PLACEMENT') ? (i.placement_threshold ? `Placement of at least ${pct(i.placement_threshold)}` : 'The placement') : 'Only its day') },
        ]}
      />
    </div>
  );
}

/* ── Name and wording ───────────────────────────────────────────────────────────────────────────────────────── */
interface Values {
  name: string;
  is_active: boolean;
  invoice_description: string;
}
const valuesOf = (a: AnnexureType): Values => ({
  name: a.name,
  is_active: a.is_active,
  invoice_description: a.invoice_description,
});

function Settings({ a, put, active }: { a: AnnexureType; put: (a: AnnexureType) => void; active: MilestoneConfig[] }) {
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
        const r = await api.patch<AnnexureType>(`/annexure-types/${a.id}`, { name: v.name, is_active: v.is_active, invoice_description: v.invoice_description });
        form.setErrors({});
        setSaved(valuesOf(r.data));
        form.patch(valuesOf(r.data));
        put(r.data);
        toast(r.message);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  const first = [...(active.find((s) => !s.program_id && !s.course_id)?.items ?? active[0]?.items ?? [])].sort((x, y) => x.sequence - y.sequence)[0];
  return (
    <Card title="Name and wording" sub={may ? undefined : 'You can look at these, not change them.'}>
      <FormBox
        onSubmit={save}
        error={error}
        shown={['name', 'is_active', 'invoice_description']}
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
          <CheckField form={form} name="is_active" label="Active" disabled={!may} hint="A type that is switched off cannot be chosen for new batches. Batches that already use it go on." />
        </div>

        <h3>Wording on the invoice</h3>
        <Wording form={form} disabled={!may} first={first} />
      </FormBox>
    </Card>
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
    PROGRAM: 'Skill Development Programme', COURSE: 'Full Stack Development', BATCH: 'IPP-B-0001', CENTRE: 'Sample Centre', ANNEXURE: form.values.name, MILESTONE_NO: String(first?.sequence ?? 1), MILESTONE_CODE: first?.code ?? 'M1',
    MILESTONE: first?.name ?? 'Training Commencement', MILESTONE_DESCRIPTION: first?.description ?? 'Description of the milestone', PERCENTAGE: pct(first?.percentage ?? '50').replace('%', ''), DURATION: 'Three Months', INSTALMENT: '1st', CONDITION: 'commencement',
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
