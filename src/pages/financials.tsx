import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { FilterBar } from '../components/filters';
import { CheckField, FormBox, orNull, SelectField, TextField, useForm, type Form } from '../components/form';
import { Table } from '../components/table';
import { Badge, Card, Icon, PageHead, Ready, useToast } from '../components/ui';
import { FixedNote, VersionActions } from '../components/versioned';
import { count, date, duration, inr, label, pct, today } from '../format';
import { useAction, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureType, Course, FinancialConfig, MilestoneConfig } from '../types';

const STATUS = { key: 'status', label: 'Status', all: 'All statuses', options: ['DRAFT', 'ACTIVE', 'INACTIVE'].map((value) => ({ value, label: label(value) })) };
export const period = (c: { effective_from: string; effective_to: string | null }) => `${date(c.effective_from)} to ${c.effective_to ? date(c.effective_to) : 'further notice'}`;

/* ── Course fees and GST (PRD §5) ──────────────────────────────────────────────────────────────────────────────────── */
export function FinancialList() {
  const can = useCan();
  const filters = useFilters(['program_id', 'course_id', 'annexure_type_id', 'status']);
  const list = useLoad<FinancialConfig[]>('/financial-configs', filters.values);
  return (
    <>
      <PageHead
        title="Course Fees and GST"
        sub="The fee of each course by Annexure, with its GST and the dates it applies. A batch takes the version in force on its start date."
        actions={
          can('financial_config.configure') ? (
            <Link className="btn" to="/config/financials/new">
              <Icon name="plus" size={16} /> New fee
            </Link>
          ) : null
        }
      />
      <FilterBar filters={filters} show={['program_id', 'course_id', 'annexure_type_id']} extra={[STATUS]} />
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Course fees"
            pin
            rows={rows}
            rowKey={(f) => f.id}
            dim={(f) => f.status === 'INACTIVE'}
            empty={filters.active ? 'No fee matches these filters.' : 'No course has a fee yet. A batch needs one before its milestones can be created.'}
            columns={[
              { key: 'course', label: 'Course', cell: (f) => (<><Link to={`/config/financials/${f.id}`}>{f.course_name}</Link><small>{f.program_name}</small></>) },
              { key: 'annexure', label: 'Annexure', nowrap: true, cell: (f) => (<>{f.annexure_name}<small>Version {f.version}</small></>) },
              { key: 'excl', label: 'Fee without GST', num: true, cell: (f) => inr(f.rate.per_unit.excl_gst) },
              { key: 'gst', label: 'GST', num: true, cell: (f) => (<>{inr(f.rate.per_unit.gst)}<small>{f.tax_treatment === 'TAXABLE' ? pct(f.gst_rate) : label(f.tax_treatment)}</small></>) },
              { key: 'incl', label: 'Fee with GST', num: true, cell: (f) => inr(f.rate.per_unit.incl_gst) },
              { key: 'pricing', label: 'Pricing', cell: (f) => (<>{label(f.pricing_method)}{f.billing_units ? <small>{f.billing_units} units</small> : null}</>) },
              { key: 'period', label: 'In force', cell: period },
              { key: 'batches', label: 'Batches', num: true, cell: (f) => count(f.batches) },
              { key: 'status', label: 'Status', cell: (f) => <Badge status={f.status} /> },
            ]}
          />
        )}
      </Ready>
    </>
  );
}

/* ── The form ──────────────────────────────────────────────────────────────────────────────────────────────────────── */
/* The GST percentage a new fee starts with (asked for on 2026-12-24, Q-71); it can be changed on the form. */
export const GST_RATE = '18';
export const EMPTY_FEE = {
  course_id: '',
  annexure_type_id: '',
  fee_per_student: '',
  fee_includes_gst: false,
  pricing_method: 'PER_CANDIDATE',
  billing_units: '',
  tax_treatment: 'TAXABLE',
  gst_rate: GST_RATE,
  milestone_config_set_id: '',
  effective_from: today(),
  effective_to: '',
};
type Values = typeof EMPTY_FEE;
const toForm = (c: FinancialConfig): Values => Object.fromEntries(Object.entries(EMPTY_FEE).map(([k, d]) => [k, typeof d === 'boolean' ? c[k as 'fee_includes_gst'] : (c[k as keyof FinancialConfig] ?? '')])) as Values;
export const feeBody = (v: Values) => ({
  fee_per_student: v.fee_per_student.trim(),
  fee_includes_gst: v.fee_includes_gst,
  pricing_method: v.pricing_method,
  billing_units: v.pricing_method === 'PER_CANDIDATE' ? null : orNull(v.billing_units),
  tax_treatment: v.tax_treatment,
  gst_rate: v.tax_treatment === 'TAXABLE' ? v.gst_rate.trim() : '0',
  milestone_config_set_id: v.milestone_config_set_id || null,
  effective_from: v.effective_from || undefined,
  effective_to: v.effective_to || null,
});

/* `active`: for a fee that is put in force at once, which cannot use a draft. `until`: the day it ends by itself, before the next one.
   `oneBatch`: a fee of one batch alone, which has no dates of its own. */
export function FeeFields({ form, course, annexure, disabled, active, until, oneBatch, rowTerms }: { form: Form<Values>; course: string; annexure: string; disabled?: boolean; active?: boolean; until?: string | null; oneBatch?: boolean; /* The row of the Annexure has its own payment terms: none are chosen here. */ rowTerms?: boolean }) {
  const v = form.values;
  const taxable = v.tax_treatment === 'TAXABLE';
  const unit = { PER_CANDIDATE: 'per student', PER_MONTH: 'per student per month', PER_DAY: 'per student per day' }[v.pricing_method] ?? 'per student';
  const courses = useLoad<Course[]>(course ? `/courses/${course}` : null) as unknown as { data: Course | null };
  const sets = useLoad<MilestoneConfig[]>(annexure ? '/milestone-configs' : null, { annexure_type_id: annexure });
  const program = courses.data?.program_id;
  const usable = (sets.data ?? []).filter((s) => (!s.course_id || s.course_id === course) && (!s.program_id || s.program_id === program) && (active ? s.status === 'ACTIVE' : s.status !== 'INACTIVE' || s.id === v.milestone_config_set_id));
  return (
    <>
      <h3>Fee</h3>
      <div className="form-grid">
        <TextField form={form} name="fee_per_student" label={`Course fee ${unit} (₹)`} required inputMode="decimal" disabled={disabled} maxLength={15} />
        <SelectField form={form} name="pricing_method" label="Pricing" required disabled={disabled} options={['PER_CANDIDATE', 'PER_MONTH', 'PER_DAY'].map((value) => ({ value, label: label(value) }))} />
        {v.pricing_method !== 'PER_CANDIDATE' ? (
          <TextField form={form} name="billing_units" label={v.pricing_method === 'PER_MONTH' ? 'Months billed per student' : 'Days billed per student'} required inputMode="decimal" disabled={disabled} />
        ) : null}
      </div>
      <h3>GST</h3>
      <div className="form-grid">
        <SelectField
          form={form}
          name="tax_treatment"
          label="GST treatment"
          required
          disabled={disabled}
          options={['TAXABLE', 'EXEMPT', 'NOT_APPLICABLE'].map((value) => ({ value, label: label(value) }))}
          onPick={(x) => form.patch(x === 'TAXABLE' ? { gst_rate: GST_RATE } : { fee_includes_gst: false, gst_rate: '' })}
        />
        {taxable ? <TextField form={form} name="gst_rate" label="GST percentage" required inputMode="decimal" disabled={disabled} maxLength={6} hint="Change it if the approved rate is different." /> : null}
        {taxable ? <CheckField form={form} name="fee_includes_gst" label="The fee above includes GST" disabled={disabled} /> : null}
      </div>
      {oneBatch && rowTerms ? null : <h3>{oneBatch ? 'Milestones' : 'Use'}</h3>}
      <div className="form-grid">
        {oneBatch ? null : (
          <>
            <TextField form={form} name="effective_from" label="In force from" type="date" required disabled={disabled} hint="Compared with the start date of a batch." />
            <TextField form={form} name="effective_to" label="In force until" type="date" disabled={disabled} hint={until ? `Empty: until ${date(until)}, because from the next day the fee already entered applies.` : 'Empty: until further notice.'} />
          </>
        )}
        {rowTerms ? null : <SelectField
          form={form}
          name="milestone_config_set_id"
          label="Milestone configuration"
          disabled={disabled}
          empty="The one that applies to the batch"
          options={usable.map((s) => ({ value: s.id, label: `${s.name}, version ${s.version}${s.status === 'DRAFT' ? ' (draft)' : ''}` }))}
          hint="Choose one only when this fee needs other milestones than usual."
        />}
      </div>
    </>
  );
}

export function FinancialNew() {
  const go = useNavigate();
  const toast = useToast();
  const courses = useLoad<Course[]>('/courses', { is_active: true });
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  const [asked] = useSearchParams();
  const form = useForm({ ...EMPTY_FEE, course_id: asked.get('course') ?? '', annexure_type_id: asked.get('annexure') ?? '', effective_from: asked.get('from') || EMPTY_FEE.effective_from });
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      try {
        const v = form.values;
        const r = await api.post<FinancialConfig>('/financial-configs', { course_id: v.course_id || undefined, annexure_type_id: v.annexure_type_id || undefined, ...feeBody(v) });
        toast(r.message);
        go(`/config/financials/${r.data.id}`);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  return (
    <>
      <PageHead title="New course fee" sub="Saved as a draft. Batches use it once it is activated." back={{ to: '/config/financials', label: 'Course fees and GST' }} />
      <Card>
        <FormBox
          onSubmit={save}
          error={error}
          shown={Object.keys(EMPTY_FEE)}
          actions={
            <>
              <Link className="btn ghost" to="/config/financials">
                Cancel
              </Link>
              <button className="btn" disabled={busy}>
                {busy ? 'Saving…' : 'Save draft'}
              </button>
            </>
          }
        >
          <div className="form-grid">
            <SelectField form={form} name="course_id" label="Course" required empty="Choose a course" options={(courses.data ?? []).map((c) => ({ value: c.id, label: `${c.name} (${c.program_name})` }))} onPick={() => form.set('milestone_config_set_id', '')} />
            <SelectField form={form} name="annexure_type_id" label="Annexure" required empty="Choose the Annexure" options={(annexures.data ?? []).filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.name }))} onPick={() => form.set('milestone_config_set_id', '')} />
          </div>
          <FeeFields form={form} course={form.values.course_id} annexure={form.values.annexure_type_id} />
        </FormBox>
      </Card>
    </>
  );
}

export function FinancialPage() {
  const { id } = useParams();
  const config = useLoad<FinancialConfig>(`/financial-configs/${id}`);
  return <Ready of={config}>{(c) => <Financial key={`${c.id} ${c.status}`} c={c} reload={config.reload} put={config.put} />}</Ready>;
}

function Financial({ c, reload, put }: { c: FinancialConfig; reload: () => void; put: (c: FinancialConfig) => void }) {
  const can = useCan();
  const toast = useToast();
  const form = useForm(toForm(c));
  const [saved, setSaved] = useState(form.values);
  const dirty = JSON.stringify(saved) !== JSON.stringify(form.values);
  const editable = c.status === 'DRAFT' && can('financial_config.configure');
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      try {
        const r = await api.put<FinancialConfig>(`/financial-configs/${c.id}`, feeBody(form.values));
        form.setErrors({});
        setSaved(form.values);
        put(r.data);
        toast(r.message);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  const per = c.pricing_method === 'PER_CANDIDATE' ? 'Per student' : label(c.pricing_method);
  return (
    <>
      <PageHead
        title={`${c.course_name}, ${c.annexure_name}`}
        sub={`Version ${c.version}. ${c.program_name}${c.duration_value ? `, ${duration(c.duration_value, c.duration_unit)}` : ''}`}
        back={{ to: '/config/financials', label: 'Course fees and GST' }}
        actions={<VersionActions c={c} base="/financial-configs" list="/config/financials" may={{ configure: can('financial_config.configure'), activate: can('financial_config.activate') }} dirty={dirty} reload={reload} />}
      />
      <FixedNote c={c} />
      <div className="cols wide-left">
        <Card>
          <FormBox
            onSubmit={save}
            error={error}
            shown={Object.keys(EMPTY_FEE)}
            actions={
              editable ? (
                <button className="btn" disabled={busy || !dirty}>
                  {busy ? 'Saving…' : dirty ? 'Save draft' : 'Saved'}
                </button>
              ) : null
            }
          >
            <FeeFields form={form} course={c.course_id} annexure={c.annexure_type_id} disabled={!editable} />
          </FormBox>
        </Card>
        <Card title="Rate" sub={dirty ? 'Of the saved version, without your latest changes.' : 'As it enters the purchase orders and invoices.'}>
          <RateTable name={per} r={c.rate.per_unit} />
          {c.rate.per_student && c.pricing_method !== 'PER_CANDIDATE' ? <RateTable name="Per student" r={c.rate.per_student} /> : null}
        </Card>
      </div>
    </>
  );
}

const RateTable = ({ name, r }: { name: string; r: { excl_gst: string; gst: string; incl_gst: string } }) => (
  <table className="money-sum" style={{ marginBottom: 14 }}>
    <caption className="small muted" style={{ textAlign: 'left' }}>
      {name}
    </caption>
    <tbody>
      <tr>
        <td>Without GST</td>
        <td>{inr(r.excl_gst)}</td>
      </tr>
      <tr>
        <td>GST</td>
        <td>{inr(r.gst)}</td>
      </tr>
      <tr className="sum">
        <td>With GST</td>
        <td>{inr(r.incl_gst)}</td>
      </tr>
    </tbody>
  </table>
);
