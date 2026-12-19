import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { CheckField, FormDialog, orNull, SelectField, TextField, useForm } from '../components/form';
import { Table } from '../components/table';
import { Notice, PageHead, Ready, useToast } from '../components/ui';
import { count, date, dateTime, listed, pct } from '../format';
import { countsChanged, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureType, Course, FinancialConfig, LobbyBatch, MilestoneConfig } from '../types';
import { expected } from './annexures';

/*
 * The lobby (docs/OPEN_QUESTIONS.md, Q-45): courses that have started, and approved batches, whose invoicing waits for
 * something. Each says what; once nothing is missing a batch leaves by itself and its milestones start.
 */
export function LobbyPage() {
  const toast = useToast();
  const list = useLoad<LobbyBatch[]>('/lobby');
  const [ask, setAsk] = useState<{ is: 'course' | 'annexure' | 'choose'; b: LobbyBatch } | null>(null);
  const done = (message: string) => {
    toast(message);
    list.reload();
    countsChanged();
  };
  return (
    <>
      <PageHead title="Started Courses" sub="Courses that have started and wait for their configuration. As soon as nothing is missing, a batch leaves this list and its invoices follow the Annexure." />
      <Ready of={list}>
        {(rows) => (
          <>
            <Table
              caption="Started courses that wait"
              pin
              rows={rows}
              rowKey={(b) => b.id}
              empty="Nothing waits. A course that starts in the other system appears here by itself, or goes straight to invoicing when it is already configured."
              columns={[
                { key: 'name', label: 'Batch', cell: (b) => (<><Link to={`/batches/${b.id}`}>{b.name ?? 'Batch without a name'}</Link><small>{listed(b.external_code, b.centre_name)}</small></>) },
                { key: 'course', label: 'Course', cell: (b) => (<>{b.course_name ?? b.external_course?.name ?? '–'}<small>{b.program_name}</small></>) },
                { key: 'dates', label: 'Start and end', nowrap: true, cell: (b) => (<>{date(b.start_date)}<small>{listed(date(b.end_date), b.external_ended_at && 'ended')}</small></>) },
                { key: 'students', label: 'Students', num: true, cell: (b) => (<>{count(b.approved_quantity ?? b.batch_quantity)}{b.approved_quantity !== null && b.batch_quantity !== null ? <small>of {count(b.batch_quantity)}</small> : null}</>) },
                { key: 'started', label: 'Started there', nowrap: true, cell: (b) => (b.external_started_at ? dateTime(b.external_started_at) : '–') },
                {
                  key: 'needs',
                  label: 'What is missing',
                  cell: (b) =>
                    b.needs.length ? (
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
            {ask?.is === 'course' ? <ConfirmCourse b={ask.b} onClose={() => setAsk(null)} done={done} /> : null}
            {ask?.is === 'annexure' ? (
              <Configure b={ask.b} from={rows.filter((x) => x.course_id === ask.b.course_id && x.start_date).map((x) => x.start_date!).sort()[0] ?? ask.b.start_date ?? ''} onClose={() => setAsk(null)} done={done} />
            ) : null}
            {ask?.is === 'choose' ? <Choose b={ask.b} onClose={() => setAsk(null)} done={done} /> : null}
          </>
        )}
      </Ready>
    </>
  );
}

/* The one thing to do next, for whom may do it. */
function Next({ b, ask }: { b: LobbyBatch; ask: (is: 'course' | 'annexure' | 'choose') => void }) {
  const can = useCan();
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

/* The payment terms the batch would get from an Annexure: those of its course, else its program, else of every course. */
function Terms({ b, annexure }: { b: LobbyBatch; annexure: string }) {
  const can = useCan();
  const sets = useLoad<MilestoneConfig[]>(annexure && can('milestone_config.view', 'financial_config.view') ? '/milestone-configs' : null, { annexure_type_id: annexure, status: 'ACTIVE' });
  if (!annexure || !sets.data) return null;
  const on = b.start_date ?? '';
  const inForce = sets.data.filter((s) => s.effective_from <= on && (!s.effective_to || s.effective_to >= on));
  const set = inForce.find((s) => s.course_id && s.course_id === b.course_id) ?? inForce.find((s) => !s.course_id && s.program_id && s.program_id === b.program_id) ?? inForce.find((s) => !s.course_id && !s.program_id);
  if (!set)
    return (
      <Notice tone="warn">
        This Annexure has no payment terms in force on {date(b.start_date)}. <Link to={`/config/annexures/${annexure}`}>Set them first</Link>, then come back.
      </Notice>
    );
  return (
    <div style={{ marginTop: 14 }}>
      <Table
        caption={`Payment terms of ${set.annexure_name}`}
        rows={set.items}
        rowKey={(i) => String(i.sequence)}
        empty=""
        columns={[
          { key: 'name', label: 'Invoice', cell: (i): ReactNode => (<><b>{i.code}</b> {i.name}</>) },
          { key: 'share', label: 'Share', num: true, cell: (i) => pct(i.percentage) },
          { key: 'when', label: 'When', cell: expected },
        ]}
      />
    </div>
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
