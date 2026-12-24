import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { DATE_METHODS, DATE_VALUE as VALUE, dayHint } from '../components/annexure-forms';
import { CheckField, FormBox, orNull, SelectField, TextField, useForm, whole, type Form } from '../components/form';
import { Card, Icon, Notice, PageHead, Ready, useToast } from '../components/ui';
import { FixedNote, VersionActions } from '../components/versioned';
import { fromPaise, label, paise, pct, today } from '../format';
import { useAction, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureType, Course, MilestoneConfig, MilestoneItem, Program } from '../types';
import { typesOf } from './annexures';

/*
 * The payment milestones of an Annexure (PRD §6.4): their share of the fee, their condition and when they are expected. Opened
 * from the page of the Annexure, which lists them.
 */
const scopeOf = (s: MilestoneConfig) => s.course_name ?? s.program_name ?? 'Every course';

/* ── The form: the configuration and its milestones ────────────────────────────────────────────────────────────────── */
interface ItemForm {
  key: number;
  code: string;
  name: string;
  description: string;
  percentage: string;
  eligibility_type: string;
  eligibility_condition: string;
  date_method: string;
  date_value: string;
  fixed_date: string;
  required_verifications: string[];
  required_documents: { code: string; label: string }[];
  requires_approval: boolean;
  placement_threshold: string;
  not_payable_after_days: string;
  payment_terms_days: string;
}
let nextKey = 1;
const newItem = (n: number): ItemForm => ({
  key: nextKey++, code: `M${n}`, name: '', description: '', percentage: '', eligibility_type: '', eligibility_condition: '', date_method: '', date_value: '', fixed_date: '',
  required_verifications: [], required_documents: [], requires_approval: true, placement_threshold: '', not_payable_after_days: '', payment_terms_days: '',
});
const toItem = (i: MilestoneItem): ItemForm => ({
  key: nextKey++, code: i.code, name: i.name, description: i.description ?? '', percentage: i.percentage, eligibility_type: i.eligibility_type, eligibility_condition: i.eligibility_condition,
  date_method: i.date_method, date_value: i.date_value ?? '', fixed_date: i.fixed_date ?? '', required_verifications: i.required_verifications, required_documents: i.required_documents.map((d) => ({ ...d })),
  requires_approval: i.requires_approval, placement_threshold: i.placement_threshold ?? '', not_payable_after_days: String(i.not_payable_after_days ?? ''), payment_terms_days: String(i.payment_terms_days ?? ''),
});
/* M1, M2, … by place, and the code of a document from its name; other codes, given before, are kept. */
const codeOf = (i: ItemForm, index: number) => (!i.code || /^M\d+$/.test(i.code) ? `M${index + 1}` : i.code);
const documentCode = (d: { code: string; label: string }, index: number) => {
  if (d.code) return d.code;
  const made = d.label.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36);
  return made.length > 1 ? `${made}_${index + 1}` : `DOCUMENT_${index + 1}`;
};
const itemBody = (i: ItemForm, index: number) => ({
  sequence: index + 1,
  code: codeOf(i, index),
  name: i.name,
  description: orNull(i.description),
  percentage: i.percentage.trim(),
  eligibility_type: i.eligibility_type || undefined,
  eligibility_condition: i.eligibility_condition,
  date_method: i.date_method || undefined,
  date_value: VALUE[i.date_method] ? orNull(i.date_value) : null,
  fixed_date: i.date_method === 'FIXED_DATE' ? i.fixed_date || null : null,
  required_verifications: i.required_verifications,
  required_documents: i.required_documents.map((d, k) => ({ ...d, code: documentCode(d, k) })),
  requires_approval: i.requires_approval,
  placement_threshold: i.eligibility_type === 'PLACEMENT' ? orNull(i.placement_threshold) : null,
  not_payable_after_days: whole(i.not_payable_after_days),
  payment_terms_days: whole(i.payment_terms_days),
});

interface Values {
  name: string;
  effective_from: string;
  effective_to: string;
  items: ItemForm[];
}
const body = (v: Values) => ({ name: v.name, effective_from: v.effective_from || undefined, effective_to: v.effective_to || null, items: v.items.map(itemBody) });

function Fields<T extends Values>({ form: f, annexure, disabled }: { form: Form<T>; annexure?: AnnexureType; disabled?: boolean }) {
  const form = f as unknown as Form<Values>;
  const items = form.values.items;
  /* The condition types the Annexure uses (the server checks them again on activation). */
  const types = typesOf(annexure?.rules);
  const shares = items.map((i) => paise(i.percentage));
  const total = shares.every((s) => s !== null) ? shares.reduce<bigint>((a, b) => a + b!, 0n) : null;
  /* Every change of one milestone writes the list again; its error messages go with the field that changed. */
  const change = (index: number, v: Partial<ItemForm>) => {
    const errors = Object.fromEntries(Object.entries(form.errors).filter(([k]) => !Object.keys(v).some((x) => k === `items.${index}.${x}` || k.startsWith(`items.${index}.${x}.`))));
    form.set('items', items.map((i, n) => (n === index ? { ...i, ...v } : i)));
    form.setErrors(errors);
  };
  const move = (index: number, by: number) => {
    const list = [...items];
    const [x] = list.splice(index, 1);
    list.splice(index + by, 0, x!);
    form.set('items', list);
    form.setErrors({});
  };
  return (
    <>
      <div className="form-grid">
        <TextField form={form} name="name" label="Name" required disabled={disabled} maxLength={150} />
        <div />
        <TextField form={form} name="effective_from" label="In force from" type="date" required disabled={disabled} hint="Compared with the start date of a batch. To replace a version in force, choose a later day than it started on." />
        <TextField form={form} name="effective_to" label="In force until" type="date" disabled={disabled} hint="Empty: until further notice." />
      </div>
      <h3>
        Milestones{' '}
        {total === null ? null : (
          <span className={total === 10000n ? 'muted' : 'err'} style={{ fontWeight: 500 }}>
            (together {pct(fromPaise(total))}{total === 10000n ? '' : ', must be 100%'})
          </span>
        )}
      </h3>
      {form.errors.items ? <Notice tone="error">{form.errors.items}</Notice> : null}
      {items.map((i, n) => (
        <Item key={i.key} i={i} n={n} last={items.length - 1} types={types} errors={form.errors} disabled={disabled} change={(v) => change(n, v)} move={(by) => move(n, by)} remove={() => { form.set('items', items.filter((_x, k) => k !== n)); form.setErrors({}); }} />
      ))}
      {disabled ? null : (
        <button type="button" className="btn ghost" onClick={() => form.set('items', [...items, newItem(items.length + 1)])} disabled={items.length >= 20}>
          <Icon name="plus" size={16} /> Add milestone
        </button>
      )}
    </>
  );
}

interface ItemProps {
  i: ItemForm;
  n: number;
  last: number;
  types: string[];
  errors: Record<string, string>;
  disabled?: boolean;
  change: (v: Partial<ItemForm>) => void;
  move: (by: number) => void;
  remove: () => void;
}
function Item({ i, n, last, types, errors, disabled, change, move, remove }: ItemProps) {
  const own = Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith(`items.${n}.`)).map(([k, m]) => [k.slice(`items.${n}.`.length), m]));
  /* The milestone as a form of its own, so the same fields and messages serve here. */
  const form: Form<ItemForm> = { values: i, set: (k, v) => change({ [k]: v }), patch: change, errors: own, setErrors: () => undefined, changed: false };
  const placement = i.eligibility_type === 'PLACEMENT';
  /* The general payment terms count (Company and Settings); a milestone that was given its own keeps them. */
  const [ownTerms] = useState(!!i.payment_terms_days);
  const docError = Object.entries(own).find(([k]) => k.startsWith('required_documents'))?.[1];
  return (
    <section className="item-card" aria-label={`Milestone ${n + 1}`}>
      <header>
        <b>
          {codeOf(i, n)} {i.name || 'New milestone'}
        </b>
        {disabled ? null : (
          <div className="row-actions">
            <button type="button" className="btn ghost sm" disabled={n === 0} onClick={() => move(-1)} aria-label={`Move milestone ${n + 1} up`}>
              Up
            </button>
            <button type="button" className="btn ghost sm" disabled={n === last} onClick={() => move(1)} aria-label={`Move milestone ${n + 1} down`}>
              Down
            </button>
            <button type="button" className="btn danger sm" onClick={remove} aria-label={`Remove milestone ${n + 1}`}>
              Remove
            </button>
          </div>
        )}
      </header>
      <div className="form-grid three">
        <TextField form={form} name="name" label="Name" required disabled={disabled} maxLength={150} />
        <TextField form={form} name="percentage" label="Share of the fee (%)" required inputMode="decimal" disabled={disabled} maxLength={6} />
        <SelectField form={form} name="eligibility_type" label="Condition type" required empty="Choose" disabled={disabled} options={types.map((value) => ({ value, label: label(value) }))} />
        <SelectField form={form} name="date_method" label="Invoice due" required empty="Choose" disabled={disabled} options={DATE_METHODS.filter((m) => n > 0 || m !== 'DAYS_AFTER_PREVIOUS').map((value) => ({ value, label: label(value) }))} />
        {VALUE[i.date_method] ? <TextField form={form} name="date_value" label={VALUE[i.date_method]!} required inputMode="decimal" disabled={disabled} hint={dayHint(i.date_method, i.date_value)} /> : null}
        {i.date_method === 'FIXED_DATE' ? <TextField form={form} name="fixed_date" label="Fixed date" type="date" required disabled={disabled} /> : null}
        {i.eligibility_type === 'PLACEMENT' ? <TextField form={form} name="placement_threshold" label="Placement needed (%)" required inputMode="decimal" disabled={disabled} maxLength={6} /> : null}
        <TextField form={form} name="eligibility_condition" label="Condition, as printed" required wide disabled={disabled} maxLength={1000} hint="For example: after the training has commenced." />
        {ownTerms ? <TextField form={form} name="payment_terms_days" label="Payment due after (days)" inputMode="numeric" disabled={disabled} hint="Empty: the general payment terms." /> : null}
        {placement ? <TextField form={form} name="not_payable_after_days" label="No longer payable after (days)" inputMode="numeric" disabled={disabled} hint="Counted from the expected date. Empty: never." /> : null}
        <fieldset className="wide" disabled={disabled}>
          <legend>Documents enclosed with the invoice</legend>
          {i.required_documents.map((d, k) => (
            <div key={k} className="filters" style={{ marginBottom: 8 }}>
              <div className="filter search">
                <input className="inp" aria-label={`Name of document ${k + 1}`} placeholder="Name, for example Attendance sheet" value={d.label} maxLength={120} onChange={(e) => change({ required_documents: i.required_documents.map((x, m) => (m === k ? { ...x, label: e.target.value } : x)) })} />
              </div>
              {disabled ? null : (
                <button type="button" className="btn ghost sm clear" onClick={() => change({ required_documents: i.required_documents.filter((_x, m) => m !== k) })}>
                  Remove
                </button>
              )}
            </div>
          ))}
          {placement ? <span className="hint">They are uploaded with the placement figures, and the invoice waits for them.</span> : null}
          {i.required_documents.length || !disabled ? null : <span className="muted small">None.</span>}
          {docError ? <div className="err" role="alert">{docError}</div> : null}
          {disabled ? null : (
            <button type="button" className="link-btn small" onClick={() => change({ required_documents: [...i.required_documents, { code: '', label: '' }] })}>
              Add a document
            </button>
          )}
        </fieldset>
        {placement ? <CheckField form={form} name="requires_approval" label="The placement must be approved" hint="When off, submitting it is enough." disabled={disabled} /> : null}
      </div>
    </section>
  );
}

const SHOWN = ['name', 'effective_from', 'effective_to', 'items'];
const shownKeys = (errors: Record<string, string>) => [...SHOWN, ...Object.keys(errors).filter((k) => /^items\.\d+\./.test(k))];

export function MilestoneNew() {
  const go = useNavigate();
  const toast = useToast();
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  const programs = useLoad<Program[]>(useCan()('masters.view', 'batches.view', 'financial_config.view') ? '/programs' : null);
  const [asked] = useSearchParams();
  const back = asked.get('annexure') ? `/config/annexures/${asked.get('annexure')}` : '/config/annexures';
  const form = useForm({ annexure_type_id: asked.get('annexure') ?? '', program_id: '', course_id: '', name: '', effective_from: today(), effective_to: '', items: [newItem(1)] });
  const v = form.values;
  const courses = useLoad<Course[]>(v.program_id ? '/courses' : null, { program_id: v.program_id });
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      try {
        const r = await api.post<MilestoneConfig>('/milestone-configs', { annexure_type_id: v.annexure_type_id || undefined, program_id: v.program_id || null, course_id: v.course_id || null, ...body(v) });
        toast(r.message);
        go(`/config/milestones/${r.data.id}`);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  return (
    <>
      <PageHead title="New payment terms" sub="Saved as a draft. Batches use them once they are activated." back={{ to: back, label: 'Annexure' }} />
      <Card>
        <FormBox
          onSubmit={save}
          error={error}
          shown={['annexure_type_id', 'program_id', 'course_id', ...shownKeys(form.errors)]}
          actions={
            <>
              <Link className="btn ghost" to={back}>
                Cancel
              </Link>
              <button className="btn" disabled={busy}>
                {busy ? 'Saving…' : 'Save draft'}
              </button>
            </>
          }
        >
          <div className="form-grid three" style={{ marginBottom: 14 }}>
            <SelectField form={form} name="annexure_type_id" label="Annexure" required empty="Choose the Annexure" options={(annexures.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
            <SelectField form={form} name="program_id" label="Only for the program" empty="Every program" options={(programs.data ?? []).map((p) => ({ value: p.id, label: p.name }))} onPick={() => form.set('course_id', '')} />
            <SelectField form={form} name="course_id" label="Only for the course" empty="Every course" disabled={!v.program_id} options={(courses.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          </div>
          {v.annexure_type_id ? <Fields form={form} annexure={annexures.data?.find((a) => a.id === v.annexure_type_id)} /> : <p className="muted">Choose the Annexure first: it decides which milestones are possible.</p>}
        </FormBox>
      </Card>
    </>
  );
}

export function MilestoneConfigPage() {
  const { id } = useParams();
  const config = useLoad<MilestoneConfig>(`/milestone-configs/${id}`);
  return <Ready of={config}>{(c) => <Config key={`${c.id} ${c.status}`} c={c} reload={config.reload} put={config.put} />}</Ready>;
}

function Config({ c, reload, put }: { c: MilestoneConfig; reload: () => void; put: (c: MilestoneConfig) => void }) {
  const can = useCan();
  const toast = useToast();
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  const [first] = useState<Values>(() => ({ name: c.name, effective_from: c.effective_from, effective_to: c.effective_to ?? '', items: c.items.map(toItem) }));
  const form = useForm<Values>(first);
  const [saved, setSaved] = useState(first);
  const dirty = JSON.stringify(saved) !== JSON.stringify(form.values);
  const editable = c.status === 'DRAFT' && can('milestone_config.configure');
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      try {
        const r = await api.put<MilestoneConfig>(`/milestone-configs/${c.id}`, body(form.values));
        form.setErrors({});
        setSaved(form.values);
        put(r.data);
        toast(r.message);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  const problems = c.status === 'DRAFT' ? (c.problems ?? []) : [];
  return (
    <>
      <PageHead
        title={c.name}
        sub={`Version ${c.version}. ${c.annexure_name}, used for: ${scopeOf(c)}`}
        back={{ to: `/config/annexures/${c.annexure_type_id}`, label: c.annexure_name }}
        actions={<VersionActions c={c} base="/milestone-configs" list="/config/milestones" back={`/config/annexures/${c.annexure_type_id}`} may={{ configure: can('milestone_config.configure'), activate: can('milestone_config.activate') }} dirty={dirty} blocked={problems.length ? 'Correct what is listed below first' : undefined} reload={reload} />}
      />
      <FixedNote c={c} />
      {problems.length ? (
        <Notice tone="warn">
          Before it can be activated:
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      <Card>
        <FormBox
          onSubmit={save}
          error={error}
          shown={shownKeys(form.errors)}
          actions={
            editable ? (
              <button className="btn" disabled={busy || !dirty}>
                {busy ? 'Saving…' : dirty ? 'Save draft' : 'Saved'}
              </button>
            ) : null
          }
        >
          <Fields form={form} annexure={annexures.data?.find((a) => a.id === c.annexure_type_id)} disabled={!editable} />
        </FormBox>
      </Card>
    </>
  );
}
