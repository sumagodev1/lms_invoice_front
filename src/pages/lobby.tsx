import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ChangeConfiguration, configuredText, Terms } from '../components/batch-configuration';
import { FilterBar } from '../components/filters';
import { CheckField, FormDialog, orNull, SelectField, TextField, useForm } from '../components/form';
import { Pager, Table } from '../components/table';
import { Badge, PageHead, Ready, Tabs, useToast } from '../components/ui';
import { count, date, dateTime, listed } from '../format';
import { countsChanged, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureType, Course, FinancialConfig, LobbyBatch } from '../types';

/*
 * The started courses (docs/OPEN_QUESTIONS.md, Q-45 and Q-58). On top those whose invoicing waits for something; each says what,
 * and once nothing is missing its milestones start by themselves. Below them those already configured: read only, and changed
 * only after the message that says so.
 */
const STATES = { '': 'All', WAITING: 'To configure', CONFIGURED: 'Already configured' } as const;
type State = keyof typeof STATES;

export function LobbyPage() {
  const toast = useToast();
  const filters = useFilters(['state', 'search', 'centre_id']);
  const list = useLoad<LobbyBatch[]>('/lobby', { ...filters.values, page: filters.page });
  const counts = useLoad<{ waiting: number; configured: number }>('/lobby/count');
  const [ask, setAsk] = useState<{ is: 'course' | 'annexure' | 'choose' | 'change'; b: LobbyBatch } | null>(null);
  const done = (message: string) => {
    toast(message);
    list.reload();
    counts.reload();
    countsChanged();
  };
  return (
    <>
      <PageHead title="Started Courses" sub="Every batch started in the other system. Configure the ones on top; a batch that is already configured is read only." />
      <Tabs
        name="Started courses"
        value={(filters.values.state in STATES ? filters.values.state : '') as State}
        onChange={(state) => filters.set({ state })}
        tabs={(Object.keys(STATES) as State[]).map((key) => {
          const n = counts.data ? (key === 'WAITING' ? counts.data.waiting : key === 'CONFIGURED' ? counts.data.configured : counts.data.waiting + counts.data.configured) : null;
          return { key, label: n === null ? STATES[key] : `${STATES[key]} (${count(n)})` };
        })}
      />
      <FilterBar filters={filters} show={['search', 'centre_id']} searchLabel="Search batch, course or centre" />
      <Ready of={list}>
        {(rows, meta) => (
          <>
            <Table
              caption="Started courses"
              pin
              rows={rows}
              rowKey={(b) => b.id}
              dim={(b) => b.state === 'CONFIGURED'}
              empty={
                filters.values.search || filters.values.centre_id
                  ? 'No started course matches these filters.'
                  : filters.values.state === 'WAITING'
                    ? 'Nothing is left to configure.'
                    : 'No course has started yet. One that starts in the other system appears here by itself.'
              }
              columns={[
                { key: 'name', label: 'Batch', cell: (b) => (<><Link to={`/batches/${b.id}`}>{b.name ?? 'Batch without a name'}</Link><small>{listed(b.external_code, b.centre_name)}</small></>) },
                { key: 'course', label: 'Course', cell: (b) => (<>{b.course_name ?? b.external_course?.name ?? '–'}<small>{b.program_name}</small></>) },
                { key: 'dates', label: 'Start and end', nowrap: true, cell: (b) => (<>{date(b.start_date)}<small>{listed(date(b.end_date), b.external_ended_at && 'ended')}</small></>) },
                { key: 'students', label: 'Students', num: true, cell: (b) => (<>{count(b.approved_quantity ?? b.batch_quantity)}{b.approved_quantity !== null && b.batch_quantity !== null ? <small>of {count(b.batch_quantity)}</small> : null}</>) },
                { key: 'started', label: 'Started there', nowrap: true, cell: (b) => (b.external_started_at ? dateTime(b.external_started_at) : '–') },
                {
                  key: 'needs',
                  label: 'Configuration',
                  cell: (b) =>
                    b.configured ? (
                      <>
                        <Badge status="ACTIVE">Already configured</Badge>
                        <small>{configuredText(b.configured).terms}</small>
                        <small>{configuredText(b.configured).since}</small>
                      </>
                    ) : b.needs.length ? (
                      <ul className="blockers">
                        {b.needs.map((n) => (
                          <li key={n.code}>{n.text}</li>
                        ))}
                      </ul>
                    ) : b.external_started_at || b.status === 'APPROVED' ? (
                      'Nothing. It starts within a minute.'
                    ) : (
                      'Nothing. It waits for its approval.'
                    ),
                },
                { key: 'act', label: 'Next step', cell: (b) => <Next b={b} ask={(is) => setAsk({ is, b })} /> },
              ]}
            />
            <Pager meta={meta} onPage={filters.setPage} />
            {ask?.is === 'change' ? <ChangeConfiguration id={ask.b.id} onClose={() => setAsk(null)} done={done} /> : null}
            {ask?.is === 'course' ? <ConfirmCourse b={ask.b} onClose={() => setAsk(null)} done={done} /> : null}
            {ask?.is === 'annexure' ? (
              <Configure b={ask.b} from={ask.b.waiting_from ?? ask.b.start_date ?? ''} onClose={() => setAsk(null)} done={done} />
            ) : null}
            {ask?.is === 'choose' ? <Choose b={ask.b} onClose={() => setAsk(null)} done={done} /> : null}
          </>
        )}
      </Ready>
    </>
  );
}

/* The one thing to do next, for whom may do it. */
function Next({ b, ask }: { b: LobbyBatch; ask: (is: 'course' | 'annexure' | 'choose' | 'change') => void }) {
  const can = useCan();
  if (b.state === 'CONFIGURED')
    return can('financial_config.activate') ? (
      <button type="button" className="btn ghost sm" onClick={() => ask('change')} aria-label={`Change: ${b.name}`}>
        Change
      </button>
    ) : (
      <span className="muted small">Read only.</span>
    );
  const code = b.needs[0]?.code;
  const button = (is: Parameters<typeof ask>[0], text: string) => (
    <button type="button" className="btn sm" onClick={() => ask(is)} aria-label={`${text}: ${b.name}`}>
      {text}
    </button>
  );
  const link = (to: string, text: string) => (
    <Link className="btn sm" to={to} aria-label={`${text}: ${b.name}`}>
      {text}
    </Link>
  );
  const others = <span className="muted small">Waits for someone who may do this.</span>;
  if (code === 'STUDENTS') return <span className="muted small">Comes by itself with the next answer.</span>;
  if (!code) return <Link className="btn ghost sm" to={`/batches/${b.id}`} aria-label={`Open: ${b.name}`}>Open</Link>;
  if (code === 'COURSE') return !can('batches.edit') ? others : b.external_course ? button('course', 'Confirm course') : link(`/batches/${b.id}/edit`, 'Choose course');
  if (code === 'ANNEXURE' || code === 'FEE') return can('financial_config.configure') && can('financial_config.activate') ? button('annexure', 'Configure') : others;
  if (code === 'ANNEXURE_CHOICE') return can('batches.edit') ? button('choose', 'Choose Annexure') : others;
  if (code === 'MILESTONES') return can('annexure_config.view') && b.annexure_type_id ? link(`/config/annexures/${b.annexure_type_id}`, 'Payment terms') : others;
  if (code === 'VALUES') return can('batches.edit') ? link(`/batches/${b.id}/edit`, 'Complete') : others;
  if (code === 'SWITCHED_OFF') return can('masters.view') ? link('/masters/courses', 'Courses') : others;
  return can('batches.edit') ? link(`/batches/${b.id}`, 'Review') : others;
}

const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

interface DialogProps {
  b: LobbyBatch;
  onClose: () => void;
  done: (message: string) => void;
}

/* ── The Annexure and the fee of the course, for this and all its later batches ────────────────────────────────────── */
function Configure({ b, from, onClose, done }: DialogProps & { from: string }) {
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  const form = useForm({ annexure_type_id: b.annexure_type_id ?? '', fee_per_student: '', gst: 'TAXABLE', gst_rate: '', fee_includes_gst: false, effective_from: from, bid_reference: '' });
  const v = form.values;
  const taxable = v.gst === 'TAXABLE';
  /* A fee of the same Annexure that starts later stays as it is: this one ends the day before. */
  const fees = useLoad<FinancialConfig[]>('/financial-configs', { course_id: b.course_id, status: 'ACTIVE' });
  const later = (fees.data ?? []).filter((f) => f.annexure_type_id === v.annexure_type_id && f.effective_from > v.effective_from).map((f) => f.effective_from).sort()[0];
  const until = later ? dayBefore(later) : null;
  const save = async () => {
    const draft = await api.post<FinancialConfig>('/financial-configs', {
      course_id: b.course_id,
      annexure_type_id: v.annexure_type_id || undefined,
      fee_per_student: v.fee_per_student.trim(),
      pricing_method: 'PER_CANDIDATE',
      tax_treatment: v.gst,
      gst_rate: taxable ? v.gst_rate.trim() : '0',
      fee_includes_gst: taxable && v.fee_includes_gst,
      effective_from: v.effective_from || undefined,
      effective_to: until,
      bid_reference: orNull(v.bid_reference),
    });
    try {
      done((await api.post(`/financial-configs/${draft.data.id}/activate`, {})).message);
    } catch (e) {
      /* A draft nobody asked for is not left behind. */
      await api.del(`/financial-configs/${draft.data.id}`).catch(() => undefined);
      throw e;
    }
  };
  return (
    <FormDialog title={`Configure ${b.course_name}`} form={form} size="wide" saveLabel="Save and start" onClose={onClose} save={save}>
      <div className="dialog-text">
        <p>
          The Annexure decides when each invoice is due, the fee what it amounts to. They apply to {b.name} and to every later batch of {b.course_name}, which then starts without this step.
        </p>
      </div>
      <div className="form-grid">
        <SelectField form={form} name="annexure_type_id" label="Annexure" required empty="Choose the Annexure" options={(annexures.data ?? []).filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.name }))} hint={<Link to="/config/annexures">Add or change an Annexure</Link>} />
        <TextField form={form} name="effective_from" label="In force from" type="date" required hint={until ? `Until ${date(until)}: from the next day the fee already entered applies.` : 'Compared with the start date of a batch.'} />
      </div>
      <Terms b={b} annexure={v.annexure_type_id} />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <TextField form={form} name="fee_per_student" label="Course fee per student (₹)" required inputMode="decimal" maxLength={15} />
        <SelectField form={form} name="gst" label="GST treatment" required options={[{ value: 'TAXABLE', label: 'Taxable' }, { value: 'EXEMPT', label: 'Exempt' }, { value: 'NOT_APPLICABLE', label: 'Not applicable' }]} />
        {taxable ? <TextField form={form} name="gst_rate" label="GST percentage" required inputMode="decimal" maxLength={6} hint="As approved, for example 18." /> : null}
        <TextField form={form} name="bid_reference" label="Bid reference" maxLength={200} hint="The financial bid the rate comes from." />
        {taxable ? <CheckField form={form} name="fee_includes_gst" label="The fee above includes GST" /> : null}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>
        For a fee per month or day, use <Link to={`/config/financials/new?course=${b.course_id}&annexure=${v.annexure_type_id}&from=${v.effective_from}`}>the full form</Link>.
      </p>
    </FormDialog>
  );
}

/* ── One of several Annexures ──────────────────────────────────────────────────────────────────────────────────────── */
function Choose({ b, onClose, done }: DialogProps) {
  const course = useLoad<Course>(b.course_id ? `/courses/${b.course_id}` : null);
  const form = useForm({ annexure_type_id: '' });
  return (
    <FormDialog
      title={`Annexure of ${b.name}`}
      form={form}
      saveLabel="Save"
      onClose={onClose}
      check={(v): Record<string, string> => (v.annexure_type_id ? {} : { annexure_type_id: 'Choose the Annexure' })}
      save={async () => done((await api.patch(`/batches/${b.id}`, { annexure_type_id: form.values.annexure_type_id })).message)}
    >
      <div className="dialog-text">{b.course_name} has a fee for more than one Annexure, so each of its batches is told which one it follows.</div>
      <SelectField form={form} name="annexure_type_id" label="Annexure" required empty="Choose the Annexure" options={(course.data?.annexures ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      <Terms b={b} annexure={form.values.annexure_type_id} />
    </FormDialog>
  );
}

/* ── Which course of here it is ────────────────────────────────────────────────────────────────────────────────────── */
const named = (c: { name: string; code: string | null; category: string | null }) => [c.name, [c.code, c.category].filter(Boolean).join(', ')].filter(Boolean).join(' · ');

function ConfirmCourse({ b, onClose, done }: DialogProps) {
  const can = useCan();
  const courses = useLoad<Course[]>('/courses', { program_id: b.program_id, is_active: true });
  const there = b.external_course;
  const mayAdd = can('masters.create');
  const form = useForm({ course_id: b.suggestions[0]?.id ?? '', name: there?.name ?? '', category: b.centre_name ?? '' });
  const v = form.values;
  const add = v.course_id === 'new';
  return (
    <FormDialog
      title={`Which course is "${there?.name ?? '–'}"?`}
      form={form}
      saveLabel="Confirm"
      onClose={onClose}
      check={(x): Record<string, string> => (x.course_id ? {} : { course_id: 'Choose a course' })}
      save={async () => done((await api.post(`/lobby/${b.id}/course`, add ? { new_course: { name: v.name, category: orNull(v.category) } } : { course_id: v.course_id })).message)}
    >
      <div className="dialog-text">
        <p>
          The other system calls it {there?.name ?? '–'}
          {there?.code ? ` (${there.code})` : ''}
          {b.centre_name ? `, at ${b.centre_name}` : ''}. A course of that name is already here: say once whether it is the same, and it is known for all its batches.
        </p>
      </div>
      <SelectField
        form={form}
        name="course_id"
        label="Course here"
        required
        empty="Choose a course"
        options={[...(courses.data ?? b.suggestions).map((c) => ({ value: c.id, label: named(c) })), ...(mayAdd ? [{ value: 'new', label: 'None of these: add it as a new course' }] : [])]}
        hint="The same course has the same Annexure and fee."
      />
      {add ? (
        <div className="form-grid" style={{ marginTop: 14 }}>
          <TextField form={form} name="name" label="Course name" required maxLength={300} />
          <TextField form={form} name="category" label="Category" maxLength={300} hint="Tells it apart from the one with the same name." />
        </div>
      ) : null}
    </FormDialog>
  );
}
