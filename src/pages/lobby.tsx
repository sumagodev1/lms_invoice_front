import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { RowField, useAnnexureRows } from '../components/annexure-rows';
import { ChangeConfiguration, configuredText, feeText, Terms } from '../components/batch-configuration';
import { FilterBar } from '../components/filters';
import { FormDialog, orNull, SelectField, TextField, useForm } from '../components/form';
import { Pager, Table } from '../components/table';
import { Badge, Details, Notice, PageHead, Ready, Tabs, useToast } from '../components/ui';
import { batchText, count, date, dateTime, listed } from '../format';
import { countsChanged, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import { EMPTY_FEE, FeeFields, feeBody } from './financials';
import type { AnnexureType, ApiConfig, Course, FinancialConfig, LobbyBatch } from '../types';

/*
 * The started courses (docs/OPEN_QUESTIONS.md, Q-45 and Q-58). On top those whose invoicing waits for something; each says what,
 * and once nothing is missing its milestones start by themselves. Below them those already configured: changed only
 * on purpose, with Change and a reason.
 */
const STATES = { '': 'All', WAITING: 'To configure', CONFIGURED: 'Already configured' } as const;
type State = keyof typeof STATES;

export function LobbyPage() {
  const toast = useToast();
  const filters = useFilters(['state', 'search', 'centre_id']);
  const list = useLoad<LobbyBatch[]>('/lobby', { ...filters.values, page: filters.page });
  const counts = useLoad<{ waiting: number; configured: number }>('/lobby/count');
  const [ask, setAsk] = useState<{ is: 'annexure' | 'choose' | 'change'; b: LobbyBatch } | null>(null);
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
      <PageHead title="Started Courses" sub="Every batch started in the other system. Configure the ones on top; a batch that is already configured can still be changed, with a reason." />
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
          <b>Configure</b>: the Annexure, fee and engagement order, asked for every batch. The first fee of a course is kept for the course; another one entered for a later batch is of that batch alone.
        </p>
      ) : null}
      <FilterBar filters={filters} show={['search', 'centre_id']} searchLabel="Search batch ID, name, course or centre" />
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
                { key: 'name', label: 'Batch', cell: (b) => (<><Link to={`/batches/${b.id}`}>{batchText(b, 'Batch without a name')}</Link><small>{b.centre_name}</small></>) },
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
                        {configuredText(b.configured).terms}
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

/* The one thing to do next, for whom may do it. */
function Next({ b, ask }: { b: LobbyBatch; ask: (is: 'annexure' | 'choose' | 'change') => void }) {
  const can = useCan();
  if (b.state === 'CONFIGURED')
    return (
      <div className="row-actions">
        <Badge status="ACTIVE">Already configured</Badge>
        {can('financial_config.activate') ? (
          <button type="button" className="btn ghost sm" onClick={() => ask('change')} aria-label={`Change: ${batchText(b)}`}>
            Change
          </button>
        ) : (
          <span className="muted small">Read only.</span>
        )}
      </div>
    );
  const code = b.needs[0]?.code;
  const button = (is: Parameters<typeof ask>[0], text: string) => (
    <button type="button" className="btn sm" onClick={() => ask(is)} aria-label={`${text}: ${batchText(b)}`}>
      {text}
    </button>
  );
  const link = (to: string, text: string) => (
    <Link className="btn sm" to={to} aria-label={`${text}: ${batchText(b)}`}>
      {text}
    </Link>
  );
  const others = <span className="muted small">Waits for someone who may do this.</span>;
  if (code === 'STUDENTS') return <span className="muted small">Comes by itself with the next answer.</span>;
  if (!code) return <Link className="btn ghost sm" to={`/batches/${b.id}`} aria-label={`Open: ${batchText(b)}`}>Open</Link>;
  if (code === 'COURSE') return !can('batches.edit') ? others : link(`/batches/${b.id}/edit`, 'Choose course');
  const mayConfigure = can('financial_config.configure') && can('financial_config.activate');
  /* Configure asks for the Annexure too. */
  if (code === 'ANNEXURE_CHOICE' && mayConfigure && b.needs.some((n) => n.code === 'CONFIGURE')) return button('annexure', 'Configure');
  if (code === 'ANNEXURE' || code === 'FEE' || code === 'CONFIGURE') return mayConfigure ? button('annexure', 'Configure') : others;
  if (code === 'ANNEXURE_CHOICE') return can('batches.edit') ? button('choose', 'Choose Annexure') : others;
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

/* What the form says of a fee of one batch alone: it has no dates. */
const batchFee = (v: Parameters<typeof feeBody>[0]) => {
  const { effective_from: _from, effective_to: _to, ...fee } = feeBody(v);
  return fee;
};

interface DialogProps {
  b: LobbyBatch;
  onClose: () => void;
  done: (message: string) => void;
}

/*
 * ── The configuration of a started batch ────────────────────────────────────────────────────────────────────────────────
 * Its engagement order, Annexure and fee, asked for every batch (OPEN_QUESTIONS Q-65; project owner, 2026-12-29). While the course
 * has no fee on the start date, what is entered becomes the fee of the course; after that it is the fee of this batch alone.
 */
function Configure({ b, from, onClose, done }: DialogProps & { from: string }) {
  const can = useCan();
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  const course = b.course_id ?? '';
  /* The batch's own engagement order, else the client's, else the last one entered: to keep or change. */
  const order = b.engagement_order ?? b.suggested_engagement_order ?? '';
  const mayOrder = can('batches.edit');
  const form = useForm({ ...EMPTY_FEE, course_id: course, annexure_type_id: b.needs.some((n) => n.code === 'CONFIGURE') ? '' : (b.annexure_type_id ?? ''), effective_from: from, engagement_order: order, annexure_row_id: '' });
  const v = form.values;
  /* An approved batch keeps its Annexure: a fee for another one is not about its rows. */
  const rows = useAnnexureRows(b.status === 'DRAFT' || v.annexure_type_id === b.annexure_type_id ? v.annexure_type_id : '', v.annexure_row_id);
  /* A fee of the same Annexure that starts later stays as it is: this one ends the day before. */
  const fees = useLoad<FinancialConfig[]>('/financial-configs', { course_id: course, status: 'ACTIVE' });
  const later = (fees.data ?? []).filter((f) => f.annexure_type_id === v.annexure_type_id && f.effective_from > v.effective_from).map((f) => f.effective_from).sort()[0];
  const until = later ? dayBefore(later) : null;
  /* The fees of the course in force on the start date of the batch: with one, what is entered here is for this batch alone. */
  const start = b.start_date ?? from;
  const inForce = (fees.data ?? []).filter((f) => f.effective_from <= start && (!f.effective_to || f.effective_to >= start));
  const oneBatch = b.status === 'DRAFT' && inForce.length > 0;
  const save = async () => {
    if (!fees.data) throw new Error(fees.error ? `The fees of the course could not be read: ${fees.error.message}` : 'The fees of the course are still being read. Try again in a moment.');
    /* First the order of this batch, while it is a draft: an approved batch says why it changed. */
    const entered = orNull(v.engagement_order);
    if (mayOrder && entered !== (b.engagement_order ?? null))
      await api.patch(`/batches/${b.id}`, { engagement_order: entered, ...(b.status === 'APPROVED' ? { reason: 'Engagement order entered when the course was configured' } : {}) });
    let message = 'Saved.';
    /* First its row: an approved batch starts as soon as its course has the fee. */
    if (b.status === 'APPROVED' && rows.row) await api.post(`/lobby/${b.id}/configure`, { annexure_type_id: v.annexure_type_id, annexure_row_id: rows.row.id });
    if (!oneBatch) {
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
    /* This batch alone; the next batches of the course wait for their own. */
    if (b.status === 'DRAFT') message = (await api.post(`/lobby/${b.id}/configure`, { annexure_type_id: v.annexure_type_id, ...(rows.row ? { annexure_row_id: rows.row.id } : {}), ...(oneBatch ? { fee: batchFee(v) } : {}) }).catch((e: unknown) => {
        if (e instanceof ApiError) for (const d of e.details) d.field = d.field?.replace('body.fee.', 'body.');
        throw e;
      })).message;
    done(message);
  };
  return (
    <FormDialog
      title={`Configure ${batchText(b, b.course_name ?? '')}`}
      form={form}
      size="full"
      saveLabel="Save and start"
      onClose={onClose}
      save={save}
      /* Compulsory: every invoice of the batch prints it. */
      check={(x) => {
        const wrong: Record<string, string> = {};
        if (mayOrder && !x.engagement_order.trim()) wrong.engagement_order = 'Enter the engagement order: it is printed on the invoices of this batch';
        if (!x.annexure_type_id) wrong.annexure_type_id = 'Choose the Annexure';
        else if (rows.missing) wrong[rows.rows.length ? 'annexure_row_id' : 'annexure_type_id'] = rows.missing;
        if (!x.fee_per_student.trim()) wrong.fee_per_student = 'Enter the course fee';
        return wrong;
      }}
    >
      <div className="dialog-text">
        <p>
          The Annexure decides when each invoice is due, the fee what it amounts to.{' '}
          Save and start configures {batchText(b)} alone.{' '}
          {oneBatch ? `The fee entered here is for this batch only: the fee of ${b.course_name} and its other batches stay as they are.` : `The fee is kept for ${b.course_name}; its next batches are asked for theirs.`}
        </p>
      </div>
      <h3>Batch</h3>
      <Details
        items={[
          ['Batch', batchText(b)],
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
          onPick={() => form.patch({ milestone_config_set_id: '', annexure_row_id: '' })}
          hint={<Link to="/config/annexures">Add or change an Annexure</Link>}
        />
        <RowField form={form} of={rows} onPick={() => form.set('milestone_config_set_id', '')} />
      </div>
      {/* First the row, whose details are then shown; after it the fee. */}
      {rows.rows.length && !v.annexure_row_id ? <p className="muted">Choose the Sr. No. to go on to the fee.</p> : (
      <>
      <Terms b={b} annexure={v.annexure_type_id} chosen={v.milestone_config_set_id} row={rows.row} />
      {/* The fee fields know only the fee: the engagement order beside them is not theirs. */}
      <FeeFields form={form as unknown as Parameters<typeof FeeFields>[0]['form']} course={course} annexure={v.annexure_type_id} active until={until} oneBatch={oneBatch} rowTerms={Boolean(rows.row?.terms)} />
      {oneBatch ? (
        <p className="hint">
          Now for {b.course_name}: {inForce.map((f) => `${f.annexure_name}, ${feeText(f)}`).join('; ')}.
        </p>
      ) : null}
      </>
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
      title={`Annexure of ${batchText(b)}`}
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
