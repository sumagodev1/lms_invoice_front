import { useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, messageOf } from '../api';
import { DownloadButton, PdfDialog } from '../components/files';
import { FilterBar } from '../components/filters';
import { ConfirmDialog, FormDialog, TextField, useForm } from '../components/form';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Card, Details, Modal, Notice, PageHead, Ready, useToast } from '../components/ui';
import { count, date, dateTime, inr, label, listed, pct } from '../format';
import { countsChanged, useEveryMinute, useFilters, useLoad, useSettled } from '../hooks';
import { useCan } from '../session';
import type { GridBatch, GridMilestone, GridTotals, Invoice, MilestoneDetails, QuantityChange, QuantityPreview } from '../types';
import { StillNeeded } from './batches';
import { InvoiceTable } from './invoices';
import { AddPayment, PaymentTable } from './payments';

const STATUSES = ['NOT_DUE', 'UPCOMING', 'DUE', 'GENERATED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'NOT_ELIGIBLE', 'CANCELLED'];

/*
 * The table of the invoicing user: a row per course that runs, its start and end date, and a column per milestone (PRD §8.2–8.5; as
 * many as the Annexures have). Each milestone says what its invoice will be, for how many students, and has its buttons:
 * generate (on when the milestone is reached), then payment received. A student count is changed right there (§9); who changed
 * it is kept and shown.
 */
type GridMeta = { page: number; limit: number; total: number; totalPages: number; max_milestones: number; totals: GridTotals };
type GridDialog = { is: 'generate' | 'count' | 'log' | 'payment' | 'pdf'; b: GridBatch; m: GridMilestone; /* Opened from the generate dialog: go back to it. */ back?: boolean };
/* Whether the other system has ended it: only then its completion can be invoiced. */
const ended = (b: GridBatch) => (b.external_ended_at ? 'ended' : b.end_from ? 'not ended yet' : null);
export function InvoicingGrid() {
  const can = useCan();
  const toast = useToast();
  const filters = useFilters(['search', 'program_id', 'course_id', 'centre_id', 'annexure_type_id', 'milestone_status']);
  const list = useLoad<GridBatch[], GridMeta>('/invoicing/batches', { ...filters.values, page: filters.page });
  const [dialog, setDialog] = useState<GridDialog | null>(null);
  const [pdf, setPdf] = useState<{ id: string; invoice_number: string } | null>(null);
  useEveryMinute(list.reload, !dialog && !pdf);
  const done = (message: string) => {
    toast(message);
    list.reload();
    countsChanged();
  };
  const close = () => setDialog((d) => (d?.back ? { ...d, is: 'generate', back: false } : null));
  const what = dialog ? `${dialog.m.code} of ${dialog.b.course_name}, ${dialog.b.name}` : '';
  return (
    <>
      <PageHead title="Course Invoicing" sub="Each course with its milestones. Generate invoice is on as soon as a milestone is reached; its amount follows the student count." />
      <FilterBar
        filters={filters}
        show={['search', 'program_id', 'course_id', 'centre_id', 'annexure_type_id']}
        searchLabel="Search course, batch or centre"
        extra={[{ key: 'milestone_status', label: 'Milestone status', all: 'Any status', options: STATUSES.map((value) => ({ value, label: label(value) })) }]}
      />
      <Ready of={list}>
        {(rows, meta) => {
          const columns: Column<GridBatch>[] = [
            {
              key: 'course',
              label: 'Course name',
              cell: (b) => (
                <>
                  {can('batches.view') ? <Link to={`/batches/${b.id}`}>{b.course_name}</Link> : <b>{b.course_name}</b>}
                  <small>{b.name}</small>
                  <small>{listed(b.centre_name, b.annexure_name)}</small>
                  {b.status === 'CANCELLED' ? <Badge status="CANCELLED" /> : null}
                  <small className="on-phone">
                    {listed(`${date(b.start_date)} to ${date(b.end_date)}`, ended(b))}
                  </small>
                </>
              ),
            },
            { key: 'start', label: 'Start date', nowrap: true, wide: true, cell: (b) => date(b.start_date) },
            { key: 'end', label: 'End date', nowrap: true, wide: true, cell: (b) => (<>{date(b.end_date)}{ended(b) ? <small>{ended(b)}</small> : null}</>) },
            ...Array.from({ length: meta?.max_milestones ?? 0 }, (_, i): Column<GridBatch> => ({
              key: `m${i}`,
              label: `Milestone ${i + 1}`,
              cell: (b) => {
                const m = b.milestones[i];
                return m ? <MilestoneCell b={b} m={m} open={(is) => (is === 'pdf' ? m.invoice && setPdf(m.invoice) : setDialog({ is, b, m }))} /> : <span className="muted">No milestone</span>;
              },
            })),
          ];
          return (
            <>
              {meta?.totals ? <Totals t={meta.totals} /> : null}
              <Table caption="Courses with their milestones" pin columns={columns} rows={rows} rowKey={(b) => b.id} dim={(b) => b.status === 'CANCELLED'} empty={filters.active ? 'No course matches these filters.' : 'No course has milestones yet. A course that has started appears here as soon as its Annexure and fee are set.'} />
              <Pager meta={meta} onPage={filters.setPage} />
            </>
          );
        }}
      </Ready>
      {dialog?.is === 'generate' ? (
        <GenerateDialog
          milestoneId={dialog.m.id}
          title={what}
          onClose={close}
          onCount={() => setDialog({ ...dialog, is: 'count', back: true })}
          onDone={(message, invoice) => {
            done(message);
            if (can('invoices.download')) setPdf(invoice);
          }}
        />
      ) : null}
      {dialog?.is === 'count' ? <QuantityDialog milestoneId={dialog.m.id} title={what} onClose={close} onDone={done} /> : null}
      {dialog?.is === 'log' ? <QuantityLog milestoneId={dialog.m.id} title={what} onClose={close} /> : null}
      {dialog?.is === 'payment' && dialog.m.invoice ? <AddPayment invoice={dialog.m.invoice} onClose={close} onDone={done} /> : null}
      {pdf ? <PdfDialog title={`Tax invoice ${pdf.invoice_number}`} path={`/invoices/${pdf.id}/download`} query={{ inline: true }} onClose={() => setPdf(null)} /> : null}
    </>
  );
}

/* Over every course of the filter, also those on other pages. */
const Totals = ({ t }: { t: GridTotals }) => (
  <div className="tiles" aria-label="Totals of the courses shown" role="group">
    {(
      [
        ['Ready to generate', count(t.ready)],
        ['Invoiced', inr(t.invoiced)],
        ['Received', inr(t.received)],
        ['Receivable', inr(t.receivable)],
        ['Of it overdue', inr(t.overdue)],
      ] as const
    ).map(([name, value]) => (
      <div key={name} className={(name === 'Of it overdue' && t.overdue !== '0.00') || (name === 'Ready to generate' && t.ready) ? 'tile bad' : 'tile'}>
        <span>{name}</span>
        <b>{value}</b>
      </div>
    ))}
  </div>
);

const students = (n: number) => `${count(n)} ${n === 1 ? 'student' : 'students'}`;

function MilestoneCell({ b, m, open }: { b: GridBatch; m: GridMilestone; open: (is: GridDialog['is']) => void }) {
  const can = useCan();
  const why = useId();
  const of = `${m.code}, ${b.name}`;
  const change = m.quantity_change;
  const log = change ? (
    <button type="button" className="link-btn log" onClick={() => open('log')} aria-label={`Student count log: ${of}`}>
      {count(change.previous_quantity)} → {count(change.new_quantity)} by {change.changed_by_name}, {dateTime(change.changed_at)}
    </button>
  ) : null;
  return (
    <div className={`ms ${m.status}`}>
      <div className="ms-top">
        <Link to={`/invoicing/milestones/${m.id}`} aria-label={`${m.code}, ${m.name}, of ${b.name}`}>
          <b>
            {m.code} {pct(m.percentage)}
          </b>
        </Link>
        <Badge status={m.status} />
      </div>
      <p>
        {m.name}
        {m.invoice || !m.expected_date ? null : `, ${date(m.expected_date)}`}
      </p>
      {m.invoice ? (
        <>
          <p className="ms-sum">
            <b>{inr(m.invoice.total_amount)}</b>
            <br />
            {students(m.invoice_quantity)}
          </p>
          {log}
          <p>{m.invoice.invoice_number}</p>
          <p>
            Received {inr(m.invoice.received)}
            <br />
            Receivable <b>{inr(m.invoice.outstanding)}</b>
          </p>
          <div className="ms-acts">
            {Number(m.invoice.outstanding) > 0 && can('payments.add') ? (
              <button type="button" className="btn sm" onClick={() => open('payment')} aria-label={`Payment received: ${of}`}>
                Payment received
              </button>
            ) : null}
            {can('invoices.download') ? (
              <>
                <button type="button" className="btn ghost sm" onClick={() => open('pdf')} aria-label={`View invoice: ${of}`}>
                  View invoice
                </button>
                <DownloadButton path={`/invoices/${m.invoice.id}/download`}>Download</DownloadButton>
              </>
            ) : null}
          </div>
        </>
      ) : m.not_eligible_reason ? (
        <p>{m.not_eligible_reason}</p>
      ) : (
        <>
          <p className="ms-sum">
            {m.amounts ? (
              <>
                <b>{inr(m.amounts.total)}</b>
                <br />
              </>
            ) : null}
            {students(m.invoice_quantity)}{' '}
            {b.status === 'APPROVED' && can('invoices.update_quantity') ? (
              <button type="button" className="link-btn" onClick={() => open('count')} aria-label={`Change the student count: ${of}`}>
                Change
              </button>
            ) : null}
          </p>
          {log}
          {b.status === 'APPROVED' && can('invoices.generate') ? (
            <button type="button" className="btn sm" onClick={() => open('generate')} disabled={!m.can_generate} aria-label={`Generate invoice: ${of}`} aria-describedby={m.can_generate ? undefined : why}>
              Generate invoice
            </button>
          ) : null}
          {!m.can_generate && m.blockers.length ? (
            <p id={why} className="ms-why" title={m.blockers.join('\n')}>
              {m.blockers[0]}
              {m.blockers.length > 1 ? ` and ${m.blockers.length - 1} more` : ''}
              {m.status === 'DUE' && m.blockers.some((x) => /verification|placement|document/i.test(x)) && can('batches.view') && can('verifications.create') ? (
                <>
                  {'. '}
                  <Link to={`/batches/${b.id}?tab=verifications`} aria-label={`Verifications of ${b.name}`}>
                    Verifications
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/* Who changed the student count of a milestone, when, why, and what it did to the amount (PRD §9.4). */
function QuantityLog({ milestoneId, title, onClose }: { milestoneId: string; title: string; onClose: () => void }) {
  const log = useLoad<QuantityChange[]>(`/batch-milestones/${milestoneId}/quantity-history`);
  return (
    <Modal title={`Student count log: ${title}`} onClose={onClose} size="wide">
      <Ready of={log}>{(rows) => <QuantityHistory rows={rows} />}</Ready>
    </Modal>
  );
}

/* Shows what the invoice will say before it is issued: an issued invoice is never changed. */
export function GenerateDialog({ milestoneId, title, onClose, onDone, onCount }: { milestoneId: string; title: string; onClose: () => void; onDone: (message: string, invoice: Invoice) => void; onCount?: () => void }) {
  const can = useCan();
  const details = useLoad<MilestoneDetails>(`/batch-milestones/${milestoneId}/details`);
  const d = details.data;
  return (
    <ConfirmDialog
      title={`Generate the invoice for ${title}?`}
      yes="Generate invoice"
      ready={!!d}
      onClose={onClose}
      save={async () => {
        /* With the total on screen: if someone changed the count meanwhile, nothing is issued and the new amount is shown. */
        const r = await api.post<Invoice>(`/batch-milestones/${milestoneId}/invoices`, { expected_total: d!.amounts.total }).catch((e: unknown) => {
          details.reload();
          throw e;
        });
        onDone(`${r.message}: ${r.data.invoice_number}`, r.data);
      }}
    >
      {d ? (
        <>
          <table className="money-sum">
            <tbody>
              <tr>
                <td>{d.milestone.name}</td>
                <td>{pct(d.milestone.percentage)}</td>
              </tr>
              <tr>
                <td>
                  Students{' '}
                  {onCount && can('invoices.update_quantity') ? (
                    <button type="button" className="link-btn" onClick={onCount}>
                      Change the count
                    </button>
                  ) : null}
                </td>
                <td>{count(d.quantities.invoice)}</td>
              </tr>
              <tr>
                <td>SAC code</td>
                <td>{d.sac_code ?? 'None'}</td>
              </tr>
              <AmountRows a={d.amounts} />
            </tbody>
          </table>
          {d.sac_code ? null : <Notice tone="info">No SAC code is set, so the invoice is printed without one. It can be entered in the settings or on the course first.</Notice>}
          <p style={{ marginTop: 12 }}>The tax invoice gets the next number and today's date. It is never changed afterwards; a mistake is corrected by cancelling it with a reason.</p>
        </>
      ) : details.error ? (
        <p>{details.error.message}</p>
      ) : (
        <p>Loading the amounts…</p>
      )}
    </ConfirmDialog>
  );
}

const AmountRows = ({ a }: { a: { taxable: string; gst: string; total: string } }) => (
  <>
    <tr>
      <td>Taxable amount</td>
      <td>{inr(a.taxable)}</td>
    </tr>
    <tr>
      <td>GST</td>
      <td>{inr(a.gst)}</td>
    </tr>
    <tr className="sum">
      <td>Total</td>
      <td>{inr(a.total)}</td>
    </tr>
  </>
);

/* ── Milestone details (PRD §8.6) and its invoice quantity (§9) ────────────────────────────────────────────────────── */
export function MilestonePage() {
  const { id } = useParams();
  const can = useCan();
  const toast = useToast();
  const details = useLoad<MilestoneDetails>(`/batch-milestones/${id}/details`);
  const [dialog, setDialog] = useState<'generate' | 'quantity' | 'payment' | 'pdf' | null>(null);
  /* The invoice just generated: shown at once, with its download. */
  const [pdf, setPdf] = useState<{ id: string; invoice_number: string } | null>(null);
  const close = () => setDialog(null);
  const done = (message: string) => {
    toast(message);
    details.reload();
  };
  return (
    <Ready of={details}>
      {(d) => {
        const m = d.milestone;
        const inv = d.invoice;
        return (
          <>
            <PageHead
              title={`${m.code}: ${m.name}`}
              sub={`${d.batch.name}, ${d.course.name}, ${d.program.name}`}
              back={{ to: `/invoicing/batches?search=${encodeURIComponent(d.batch.name)}`, label: 'Course invoicing' }}
              actions={
                <>
                  <Badge status={m.status} />
                  {can('batches.view') ? (
                    <Link className="btn ghost" to={`/batches/${d.batch.id}`}>
                      Open batch
                    </Link>
                  ) : null}
                  {inv && can('invoices.download') ? (
                    <button type="button" className="btn ghost" onClick={() => setDialog('pdf')}>
                      View invoice
                    </button>
                  ) : null}
                  {inv && Number(inv.outstanding) > 0 && can('payments.add') ? (
                    <button type="button" className="btn" onClick={() => setDialog('payment')}>
                      Add payment
                    </button>
                  ) : null}
                  {!inv && m.can_generate && can('invoices.generate') ? (
                    <button type="button" className="btn" onClick={() => setDialog('generate')}>
                      Generate invoice
                    </button>
                  ) : null}
                </>
              }
            />
            <div className="cols wide-left">
              <div>
                <Card title="Eligibility">
                  <Details
                    items={[
                      ['Condition', m.eligibility_condition],
                      ['Share of the fee', pct(m.percentage)],
                      ['Expected date', date(m.expected_date)],
                      ['Verifications needed', m.required_verifications.map(label).join(', ') || 'None'],
                      m.placement_threshold ? ['Placement needed', pct(m.placement_threshold)] : null,
                      ['Still needed', <StillNeeded key="n" m={m} />],
                    ]}
                  />
                </Card>
                <Card
                  title="Quantity"
                  actions={
                    !inv && d.batch.status === 'APPROVED' && m.status !== 'NOT_ELIGIBLE' && can('invoices.update_quantity') ? (
                      <button type="button" className="btn ghost sm" onClick={() => setDialog('quantity')}>
                        Change student count
                      </button>
                    ) : null
                  }
                >
                  <Details
                    items={[
                      ['Batch quantity', count(d.quantities.original)],
                      ['Approved candidates', `${count(d.quantities.approved)}${d.quantities.students_from ? ` (from ${d.quantities.students_from})` : ''}`],
                      ['Students to invoice', `${count(d.quantities.invoice)}${d.quantities.source === 'DEFAULT' ? '' : ' (changed by hand)'}`],
                    ]}
                  />
                </Card>
              </div>
              <Card title="Amounts" sub={d.amounts.from === 'INVOICE' ? 'As printed on the invoice.' : 'Calculated; fixed when the invoice is generated.'}>
                <table className="money-sum">
                  <tbody>
                    <tr>
                      <td>Course fee per student{d.financial.fee_includes_gst ? ' (including GST)' : ''}</td>
                      <td>{inr(d.financial.fee_per_student)}</td>
                    </tr>
                    {d.financial.billing_units ? (
                      <tr>
                        <td>{label(d.financial.pricing_method)}</td>
                        <td>{d.financial.billing_units} units</td>
                      </tr>
                    ) : null}
                    <tr>
                      <td>GST rate</td>
                      <td>{d.financial.tax_treatment === 'TAXABLE' ? pct(d.financial.gst_rate) : label(d.financial.tax_treatment)}</td>
                    </tr>
                    <AmountRows a={d.amounts} />
                    {inv ? (
                      <>
                        <tr>
                          <td>Received</td>
                          <td>{inr(inv.received)}</td>
                        </tr>
                        <tr className="sum">
                          <td>Outstanding</td>
                          <td>{inr(inv.outstanding)}</td>
                        </tr>
                      </>
                    ) : null}
                  </tbody>
                </table>
                {inv ? (
                  <p className="small" style={{ marginTop: 12 }}>
                    <Link to={`/invoices/${inv.id}`}>{inv.invoice_number}</Link> of {date(inv.invoice_date)}, due {date(inv.due_date)}
                  </p>
                ) : null}
              </Card>
            </div>
            {d.invoices.length ? (
              <Card title="Invoices" flush>
                <InvoiceTable rows={d.invoices} short />
              </Card>
            ) : null}
            {d.payments.length ? (
              <Card title="Payments" flush>
                <PaymentTable rows={d.payments} onChanged={details.reload} short />
              </Card>
            ) : null}
            {d.approvals.length ? (
              <Card title="Verifications" flush>
                <Table
                  caption="Verifications of this milestone"
                  rows={d.approvals}
                  rowKey={(a) => a.id}
                  empty=""
                  columns={[
                    { key: 'kind', label: 'Verification', cell: (a) => label(a.kind) },
                    { key: 'date', label: 'Date', nowrap: true, cell: (a) => date(a.event_date) },
                    { key: 'placement', label: 'Placement', num: true, cell: (a) => pct(a.placement_percentage) },
                    { key: 'submitted', label: 'Submitted', cell: (a) => `${dateTime(a.submitted_at)} by ${a.submitted_by_name}` },
                    { key: 'decided', label: 'Decided', cell: (a) => (a.decided_at ? `${dateTime(a.decided_at)} by ${a.decided_by_name}` : '–') },
                    { key: 'status', label: 'Status', cell: (a) => (<><Badge status={a.status} />{a.decision_reason ? <small>{a.decision_reason}</small> : null}</>) },
                  ]}
                />
              </Card>
            ) : null}
            {d.quantity_history.length ? (
              <Card title="Student count log" flush>
                <QuantityHistory rows={d.quantity_history} />
              </Card>
            ) : null}
            {dialog === 'generate' ? <GenerateDialog milestoneId={m.id} title={`${m.code} of ${d.batch.name}`} onClose={close} onDone={(message, invoice) => { done(message); if (can('invoices.download')) setPdf(invoice); }} onCount={() => setDialog('quantity')} /> : null}
            {dialog === 'quantity' ? <QuantityDialog milestoneId={m.id} title={`${m.code} of ${d.batch.name}`} onClose={close} onDone={done} /> : null}
            {dialog === 'payment' && inv ? <AddPayment invoice={inv} onClose={close} onDone={done} /> : null}
            {pdf ? <PdfDialog title={`Tax invoice ${pdf.invoice_number}`} path={`/invoices/${pdf.id}/download`} query={{ inline: true }} onClose={() => setPdf(null)} /> : null}
            {dialog === 'pdf' && inv ? <PdfDialog title={`Tax invoice ${inv.invoice_number}`} path={`/invoices/${inv.id}/download`} query={{ inline: true }} onClose={close} /> : null}
          </>
        );
      }}
    </Ready>
  );
}

/* A new student count with its new amounts, worked out by the server as it is typed (PRD §9.3). Only the count is changed. */
function QuantityDialog({ milestoneId, title, onClose, onDone }: { milestoneId: string; title: string; onClose: () => void; onDone: (message: string) => void }) {
  const details = useLoad<MilestoneDetails>(`/batch-milestones/${milestoneId}/details`);
  if (details.data) return <QuantityForm d={details.data} title={title} onClose={onClose} onDone={onDone} />;
  return (
    <Modal title={`Student count for ${title}`} onClose={onClose}>
      <Ready of={details}>{() => null}</Ready>
    </Modal>
  );
}
function QuantityForm({ d, title, onClose, onDone }: { d: MilestoneDetails; title: string; onClose: () => void; onDone: (message: string) => void }) {
  const can = useCan();
  const form = useForm({ quantity: String(d.quantities.invoice), reason: '' });
  const typed = useSettled(form.values.quantity.trim(), 250);
  const valid = /^[1-9]\d{0,6}$/.test(typed) ? typed : null;
  const [state, setState] = useState<{ preview: QuantityPreview | null; error: string | null }>({ preview: null, error: null });
  useEffect(() => {
    if (!valid) {
      setState({ preview: null, error: null });
      return undefined;
    }
    const stop = new AbortController();
    api
      .get<QuantityPreview>(`/batch-milestones/${d.milestone.id}/quantity-preview`, { quantity: valid }, stop.signal)
      .then((r) => setState({ preview: r.data, error: null }))
      .catch((e: unknown) => {
        if (!stop.signal.aborted) setState({ preview: null, error: e instanceof ApiError && e.status === 422 ? null : messageOf(e) });
      });
    return () => stop.abort();
  }, [valid, d.milestone.id]);
  const p = state.preview;
  const over = p?.exceeds_limit ?? false;
  return (
    <FormDialog
      title={`Student count for ${title}`}
      form={form}
      saveLabel="Save and recalculate"
      onClose={onClose}
      check={(v) => {
        const wrong: Record<string, string> = {};
        if (!/^[1-9]\d{0,6}$/.test(v.quantity.trim())) wrong.quantity = 'Enter a positive whole number';
        if (v.reason.trim().length < 3) wrong.reason = 'Reason is required (at least 3 characters)';
        return wrong;
      }}
      save={async () => onDone((await api.patch(`/batch-milestones/${d.milestone.id}/invoice-quantity`, { quantity: Number(form.values.quantity.trim()), reason: form.values.reason })).message)}
    >
      <div className="form-grid">
        <TextField form={form} name="quantity" label="Students to invoice" inputMode="numeric" required hint={`Now ${count(d.quantities.invoice)}. ${d.quantities.students_from && d.quantities.approved ? `${d.quantities.students_from} has ${count(d.quantities.approved)} students in this batch; this changes only this invoice.` : `The batch allows up to ${count(d.quantities.limit)}.`}`} />
        <div />
        <TextField form={form} name="reason" label="Reason" rows={2} required wide maxLength={1000} hint="Kept in the log with your name, the time and the amounts." />
      </div>
      {over ? (
        <div style={{ marginTop: 14 }}>
          <Notice tone="warn">
            This is more than the batch allows ({count(p?.limit)}). {can('invoices.exceed_quantity') ? 'Your role may do this; it is recorded with your reason.' : 'Your role may not do this.'}
          </Notice>
        </div>
      ) : null}
      {state.error ? <Notice tone="error">{state.error}</Notice> : null}
      {p ? (
        <div className="tbl-wrap" style={{ marginTop: 14 }}>
          <table className="tbl">
            <caption className="sr-only">Amounts now and after the change</caption>
            <thead>
              <tr>
                <th scope="col"> </th>
                <th scope="col" className="num">
                  Now ({count(p.current.quantity)})
                </th>
                <th scope="col" className="num">
                  New ({count(p.quantity)})
                </th>
              </tr>
            </thead>
            <tbody>
              {(['taxable', 'gst', 'total'] as const).map((k) => (
                <tr key={k}>
                  <td>{{ taxable: 'Taxable amount', gst: 'GST', total: 'Total' }[k]}</td>
                  <td className="num">{inr(p.current[k])}</td>
                  <td className="num">
                    <b>{inr(p.amounts[k])}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </FormDialog>
  );
}

export const QuantityHistory = ({ rows, withCode }: { rows: QuantityChange[]; withCode?: boolean }) => (
  <Table
    caption="Student count changes"
    rows={rows}
    rowKey={(q) => String(q.id)}
    empty="The student count was never changed."
    columns={[
      { key: 'when', label: 'When', nowrap: true, cell: (q) => dateTime(q.changed_at) },
      ...(withCode ? [{ key: 'code', label: 'Milestone', cell: (q: QuantityChange) => q.milestone_code ?? '–' }] : []),
      { key: 'quantity', label: 'Students', num: true, cell: (q) => `${count(q.previous_quantity)} → ${count(q.new_quantity)}` },
      { key: 'before', label: 'Previous total', num: true, cell: (q) => inr(q.previous_total) },
      { key: 'after', label: 'New total', num: true, cell: (q) => inr(q.new_total) },
      { key: 'reason', label: 'Reason', cell: (q) => (<>{q.reason}{q.exceeds_limit ? <small>Above what the batch allows</small> : null}</>) },
      { key: 'by', label: 'By', cell: (q) => q.changed_by_name },
    ]}
  />
);
