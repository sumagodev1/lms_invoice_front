import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ChangeConfiguration, configuredText, feeText, Terms } from '../components/batch-configuration';
import { FilterBar } from '../components/filters';
import { FormDialog, orNull, SelectField, TextField, useForm } from '../components/form';
import { Pager, Table } from '../components/table';
import { Badge, Details, Modal, Notice, PageHead, Ready, Tabs, useToast } from '../components/ui';
import { count, date, dateTime, listed } from '../format';
import { countsChanged, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import { EMPTY_FEE, FeeFields, feeBody } from './financials';
import type { AnnexureType, ApiConfig, Course, FinancialConfig, LobbyBatch } from '../types';

/*
 * The started courses (docs/OPEN_QUESTIONS.md, Q-45 and Q-58). On top those whose invoicing waits for something; each says what,
 * and once nothing is missing its milestones start by themselves. Below them those already configured: read only, and changed
 * only after the message that says so.
 */
const STATES = { '': 'All', WAITING: 'To configure', CONFIGURED: 'Already configured' } as const;
type State = keyof typeof STATES;
type Ask = 'course' | 'annexure' | 'choose' | 'change' | 'terms';

export function LobbyPage() {
  const toast = useToast();
  const filters = useFilters(['state', 'search', 'centre_id']);
  const list = useLoad<LobbyBatch[]>('/lobby', { ...filters.values, page: filters.page });
  const counts = useLoad<{ waiting: number; configured: number }>('/lobby/count');
  const [ask, setAsk] = useState<{ is: Ask; b: LobbyBatch } | null>(null);
  const done = (message: string) => {
    toast(message);
    list.reload();
    counts.reload();
    countsChanged();
  };
  /* Batches arrive every minute: the page shows them without being loaded again, but not while somebody fills in a dialog. */
  const { reload } = list, recount = counts.reload;
  useEffect(() => {
    if (ask) return undefined;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      reload();
      recount();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [ask, reload, recount]);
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
      <Source none={counts.data !== null && counts.data.waiting + counts.data.configured === 0} />
      {counts.data?.waiting ? (
        <p className="hint" style={{ margin: '0 0 12px' }}>
          <b>Confirm course</b>: say which course of here it is, when the names alone do not decide it; once per course. <b>Configure</b>: the Annexure, fee and engagement order of the batch. The fee is kept per course: for a course configured before, it is filled in.
        </p>
      ) : null}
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
                      <>
                        <Mark b={b} />
                        <ul className="blockers">
                          {b.needs.map((n) => (
                            <li key={n.code}>{n.text}</li>
                          ))}
                        </ul>
                      </>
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
            {ask?.is === 'terms' ? (
              <Modal title={`Payment terms of ${ask.b.name}`} onClose={() => setAsk(null)}>
                <Terms
                  b={ask.b}
                  annexure={ask.b.annexure_type_id ?? ''}
                  applied={(message) => {
                    setAsk(null);
                    done(message);
                  }}
                />
              </Modal>
            ) : null}
          </>
        )}
      </Ready>
    </>
  );
}

/* Why no batch is here, or no new one comes: what the connection to the other system says about itself. */
function Source({ none }: { none: boolean }) {
  const can = useCan();
  const list = useLoad<ApiConfig[]>(can('api_config.view') ? '/api-configs' : null);
  if (!list.data) return null;
  if (!list.data.length)
    return none ? (
      <Notice tone="warn">
        No other system is connected, so no batch can come in. <Link to="/config/api">Connect its API</Link>
      </Notice>
    ) : null;
  return (
    <>
      {list.data.map((c) => {
        const text =
          c.last_status === 'FAILED'
            ? `The last call of ${c.name} on ${dateTime(c.last_checked_at)} failed: ${c.last_error}.`
            : !none
              ? null
              : !c.last_synced_at
                ? `${c.name} is connected${c.last_checked_at ? ' and has answered' : ''}, but its batches have not been taken over yet${c.is_enabled ? '' : ': the synchronization is off'}.`
                : `${c.name} was synchronized last on ${dateTime(c.last_synced_at)}, but no batch of it is here.${
                    c.request_params.started_from ? ` Only batches that start on ${date(String(c.request_params.started_from))} or later are asked for.` : ' Its page says what each synchronization brought and left out.'
                  }`;
        return text ? (
          <Notice key={c.id} tone="warn">
            {text} <Link to={`/config/api/${c.id}`}>{c.last_synced_at || c.last_status === 'FAILED' ? 'Open the connection' : 'Open the connection and synchronize'}</Link>
          </Notice>
        ) : null;
      })}
    </>
  );
}

/* Where the batch itself stands while it waits, never its course: each batch is configured on its own (Q-65). */
function Mark({ b }: { b: LobbyBatch }) {
  const needs = (...codes: LobbyBatch['needs'][number]['code'][]) => b.needs.some((n) => codes.includes(n.code));
  if (needs('COURSE')) return null;
  const open = <Badge status="UPCOMING">To configure</Badge>;
  if (needs('ANNEXURE', 'FEE')) return open;
  if (b.configured_at) return <Badge status="PENDING">Configured, not started yet</Badge>;
  return needs('CONFIGURE') ? open : null;
}

/* The one thing to do next, for whom may do it. */
function Next({ b, ask }: { b: LobbyBatch; ask: (is: Ask) => void }) {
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
  if (code === 'ANNEXURE' || code === 'FEE' || code === 'CONFIGURE') return can('financial_config.configure') && can('financial_config.activate') ? button('annexure', 'Configure') : others;
  if (code === 'ANNEXURE_CHOICE') return can('batches.edit') ? button('choose', 'Choose Annexure') : others;
  if (code === 'FEE_TERMS') return can('financial_config.view') ? link(`/config/financials?course_id=${b.course_id}`, 'Course fee') : others;
  if (code === 'MILESTONES' && b.annexure_type_id && can('milestone_config.activate') && can('milestone_config.configure')) return button('terms', 'Payment terms');
  if (code === 'MILESTONES') return can('annexure_config.view') && b.annexure_type_id ? link(`/config/annexures/${b.annexure_type_id}`, 'Payment terms') : others;
  if (code === 'VALUES') return can('batches.edit') ? link(`/batches/${b.id}/edit`, 'Complete') : others;
  if (code === 'SWITCHED_OFF') return can('masters.view') ? link('/masters/courses', 'Courses') : others;
  return can('batches.edit') ? link(`/batches/${b.id}`, 'Review') : others;
}

const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/* Where the engagement order filled in comes from. */
const ORDER_FROM = {
  CLIENT: 'Printed on the invoices of this batch. Filled in from the client; later batches print the one of the client.',
  LAST_BATCH: 'Printed on the invoices of this batch. Filled in from the last batch configured: change it if this batch has another order.',
  OTHER_CLIENT: 'Printed on the invoices of this batch. Filled in from a client: change it if this batch has another order.',
  NONE: 'Printed on the invoices of this batch. Enter it once: the next batches are filled in with it. It can also be kept on the client (Settings, Clients).',
} as const;

interface DialogProps {
  b: LobbyBatch;
  onClose: () => void;
  done: (message: string) => void;
}

/*
 * ── The configuration of a started batch ────────────────────────────────────────────────────────────────────────────────
 * Its engagement order, and the Annexure and fee of its course: entered when the course has none in force on the start date, else
 * shown as they are. Each batch is configured on its own (OPEN_QUESTIONS Q-65).
 */
function Configure({ b, from, onClose, done }: DialogProps & { from: string }) {
  const can = useCan();
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  const course = b.course_id ?? '';
  /* The batch's own engagement order, else the client's, else the last one entered: to keep or change. */
  const order = b.engagement_order ?? b.suggested_engagement_order ?? '';
  const mayOrder = can('batches.edit');
  const form = useForm({ ...EMPTY_FEE, course_id: course, annexure_type_id: b.annexure_type_id ?? '', effective_from: from, engagement_order: order });
  const v = form.values;
  const [covered, setCovered] = useState<boolean | null>(null);
  /* A fee of the same Annexure that starts later stays as it is: this one ends the day before. */
  const fees = useLoad<FinancialConfig[]>('/financial-configs', { course_id: course, status: 'ACTIVE' });
  const later = (fees.data ?? []).filter((f) => f.annexure_type_id === v.annexure_type_id && f.effective_from > v.effective_from).map((f) => f.effective_from).sort()[0];
  const until = later ? dayBefore(later) : null;
  /* The fee of the course in force on the start date of the batch, under the Annexure chosen: kept as it is. */
  const start = b.start_date ?? from;
  const inForce = (fees.data ?? []).find((f) => f.annexure_type_id === v.annexure_type_id && f.effective_from <= start && (!f.effective_to || f.effective_to >= start));
  const save = async () => {
    /* First the order of this batch, while it is a draft: an approved batch says why it changed. */
    const entered = orNull(v.engagement_order);
    if (mayOrder && entered !== (b.engagement_order ?? null))
      await api.patch(`/batches/${b.id}`, { engagement_order: entered, ...(b.status === 'APPROVED' ? { reason: 'Engagement order entered when the course was configured' } : {}) });
    let message = 'Saved.';
    if (!inForce) {
      const fee = feeBody(v);
      const draft = await api.post<FinancialConfig>('/financial-configs', { course_id: course, annexure_type_id: v.annexure_type_id || undefined, ...fee, effective_to: fee.effective_to ?? until });
      try {
        message = (await api.post(`/financial-configs/${draft.data.id}/activate`, {})).message;
      } catch (e) {
        /* A draft nobody asked for is not left behind. */
        await api.del(`/financial-configs/${draft.data.id}`).catch(() => undefined);
        throw e;
      }
    }
    /* This batch alone; the next batches of the course wait for their own. One configured before has started with its new fee. */
    if (b.status === 'DRAFT' && (inForce || !b.configured_at)) message = (await api.post(`/lobby/${b.id}/configure`, {})).message;
    done(message);
  };
  return (
    <FormDialog
      title={`Configure ${b.name ?? b.course_name}`}
      form={form}
      size="full"
      saveLabel="Save and start"
      onClose={onClose}
      save={save}
      /* Compulsory: every invoice of the batch prints it. */
      check={(x): Record<string, string> => ({
        ...(mayOrder && !x.engagement_order.trim() ? { engagement_order: 'Enter the engagement order: it is printed on the invoices of this batch' } : {}),
        /* Saved without them, it would be configured but never start. */
        ...(covered === false ? { annexure_type_id: 'The payment terms of this Annexure do not cover the start date of the batch: see below' } : {}),
      })}
    >
      <div className="dialog-text">
        <p>
          The Annexure decides when each invoice is due, the fee what it amounts to.{' '}
          Save and start configures {b.name} alone. The fee is kept for {b.course_name}: its next batches have it filled in, and each waits for its own Save and start.
        </p>
      </div>
      <h3>Batch</h3>
      <Details
        items={[
          ['Batch', listed(b.name, b.external_code)],
          ['Course', b.course_name],
          ['Program', b.program_name],
          ['Centre', listed(b.centre_name, b.district_name)],
          ['Start and end', `${date(b.start_date)} to ${date(b.end_date)}`],
          ['Students', count(b.approved_quantity ?? b.batch_quantity)],
        ]}
      />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <TextField
          form={form}
          name="engagement_order"
          label="Engagement Order"
          wide
          maxLength={200}
          required={mayOrder}
          disabled={!mayOrder}
          hint={!mayOrder ? 'Who may edit batches can change it.' : b.engagement_order ? 'Printed on the invoices of this batch.' : ORDER_FROM[b.suggested_from ?? 'NONE']}
        />
      </div>
      <h3>Annexure</h3>
      <div className="form-grid">
        <SelectField
          form={form}
          name="annexure_type_id"
          label="Annexure"
          required
          empty="Choose the Annexure"
          options={(annexures.data ?? []).filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))}
          hint={<Link to="/config/annexures">Add or change an Annexure</Link>}
        />
      </div>
      <Terms b={b} annexure={v.annexure_type_id} chosen={inForce?.milestone_config_set_id ?? ''} found={setCovered} />
      {inForce ? (
        <>
          <h3>Fee</h3>
          <Details
            items={[
              ['Fee of the course', feeText(inForce)],
              ['In force', inForce.effective_to ? `${date(inForce.effective_from)} to ${date(inForce.effective_to)}` : `From ${date(inForce.effective_from)}`],
              inForce.bid_reference ? ['Bid reference', inForce.bid_reference] : null,
            ]}
          />
          <p className="hint">
            Filled in from {b.course_name}: kept for every batch of it. <Link to="/config/financials">Course fees</Link> has its versions; a new one there applies from its own date.
          </p>
        </>
      ) : (
        /* The fee fields know only the fee: the engagement order beside them is not theirs. */
        <FeeFields form={form as unknown as Parameters<typeof FeeFields>[0]['form']} course={course} annexure={v.annexure_type_id} active until={until} />
      )}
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
  /* A new course of the same name is told apart by the centre it came from. */
  const form = useForm({ course_id: b.suggestions[0]?.id ?? '', name: there?.name ?? '' });
  const v = form.values;
  const add = v.course_id === 'new';
  return (
    <FormDialog
      title={`Which course is "${there?.name ?? '–'}"?`}
      form={form}
      saveLabel="Confirm"
      onClose={onClose}
      check={(x): Record<string, string> => (x.course_id ? {} : { course_id: 'Choose a course' })}
      save={async () => done((await api.post(`/lobby/${b.id}/course`, add ? { new_course: { name: v.name, category: b.centre_name } } : { course_id: v.course_id })).message)}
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
          <TextField form={form} name="name" label="Course name" required wide maxLength={300} />
        </div>
      ) : null}
    </FormDialog>
  );
}
