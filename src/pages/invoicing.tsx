import { useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, messageOf } from '../api';
import { InvoiceFiles, InvoicePdf } from '../components/files';
import { FilterBar } from '../components/filters';
import { FormDialog, SelectField, TextField, useForm } from '../components/form';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Card, Details, Modal, Notice, PageHead, Ready, useToast } from '../components/ui';
import { batchSearch, batchText, count, date, dateTime, inr, label, listed, pct, today } from '../format';
import { countsChanged, useEveryMinute, useFilters, useLoad, useSettled } from '../hooks';
import { useCan } from '../session';
import type { Client, GridBatch, GridMilestone, GridTotals, Invoice, MilestoneDetails, QuantityChange, QuantityPreview } from '../types';
import { StillNeeded } from './batches';
import { checkNumber, InvoiceTable, NumberAndDate, OldAmount, RegenerateDialog, useMayRegenerate, useNextInvoice } from './invoices';
import { AddPayment, PaymentTable } from './payments';

const STATUSES = ['NOT_DUE', 'UPCOMING', 'DUE', 'GENERATED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'NOT_ELIGIBLE', 'CANCELLED'];

/*
 * The table of the invoicing user: a row per batch that runs, its name, code, course, dates and students in the first column, and a
 * column per milestone (PRD §8.2–8.5; as many as the Annexures have). Each milestone says what its invoice will be, for how many students, and has its buttons:
 * generate (on when the milestone is reached), then payment received. A student count is changed right there (§9); who changed
 * it is kept and shown.
 */
type GridMeta = { page: number; limit: number; total: number; totalPages: number; max_milestones: number; totals: GridTotals };
type GridDialog = { is: 'generate' | 'count' | 'log' | 'payment' | 'pdf' | 'regenerate'; b: GridBatch; m: GridMilestone };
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
  const close = () => setDialog(null);
  const what = dialog ? `${dialog.m.code} of ${dialog.b.course_name}, ${batchText(dialog.b)}` : '';
  return (
    <>
      <PageHead title="Course Invoicing" sub="Each batch with its milestones. Generate invoice is on as soon as a milestone is reached; its amount follows the student count." />
      <FilterBar
        filters={filters}
        show={['search', 'program_id', 'course_id', 'centre_id', 'annexure_type_id']}
        searchLabel="Search batch ID, name, course or centre"
        extra={[{ key: 'milestone_status', label: 'Milestone status', all: 'Any status', options: STATUSES.map((value) => ({ value, label: label(value) })) }]}
      />
      <Ready of={list}>
        {(rows, meta) => {
          const columns: Column<GridBatch>[] = [
            {
              key: 'batch',
              label: 'Batch',
              cell: (b) => (
                <div className="batch-cell">
                  {can('batches.view') ? <Link to={`/batches/${b.id}`}>{b.external_code || b.name}</Link> : <b>{b.external_code || b.name}</b>}
                  {b.status === 'CANCELLED' ? <Badge status="CANCELLED" /> : null}
                  {b.external_code ? <small>{b.name}</small> : null}
                  <span>{b.course_name}</span>
                  <small>{listed(b.centre_name, b.annexure_name)}</small>
                  <small>Start: {date(b.start_date)}</small>
                  <small>End: {listed(date(b.end_date), ended(b))}</small>
                  <small>Students: {b.approved_quantity === null ? count(b.batch_quantity) : `${count(b.approved_quantity)} of ${count(b.batch_quantity)}`}</small>
                  {b.external_started_at ? <small>Started there: {dateTime(b.external_started_at)}</small> : null}
                </div>
              ),
            },
            ...Array.from({ length: meta?.max_milestones ?? 0 }, (_, i): Column<GridBatch> => ({
              key: `m${i}`,
              label: `Milestone ${i + 1}`,
              cell: (b) => {
                const m = b.milestones[i];
                return m ? <MilestoneCell b={b} m={m} open={(is) => (is === 'pdf' ? m.invoice && setPdf(m.invoice) : setDialog({ is, b, m }))} /> : <span className="muted no-ms">No milestone</span>;
              },
            })),
          ];
          return (
            <>
              {meta?.totals ? <Totals t={meta.totals} /> : null}
              <div className="ms-table">
                <Table caption="Courses with their milestones" pin columns={columns} rows={rows} rowKey={(b) => b.id} dim={(b) => b.status === 'CANCELLED'} empty={filters.active ? 'No course matches these filters.' : 'No course has milestones yet. A course that has started appears here as soon as its Annexure and fee are set.'} />
              </div>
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
          onDone={(message, invoice) => {
            done(message);
            if (can('invoices.download')) setPdf(invoice);
          }}
        />
      ) : null}
      {dialog?.is === 'count' ? <QuantityDialog milestoneId={dialog.m.id} title={what} onClose={close} onDone={done} /> : null}
      {dialog?.is === 'log' ? <QuantityLog milestoneId={dialog.m.id} title={what} onClose={close} /> : null}
      {dialog?.is === 'regenerate' && dialog.m.invoice && dialog.m.regenerate ? (
        <RegenerateDialog
          milestoneId={dialog.m.id}
          i={dialog.m.invoice}
          r={dialog.m.regenerate}
          onClose={close}
          onDone={(message, invoice) => {
            done(message);
            if (can('invoices.download')) setPdf(invoice);
          }}
        />
      ) : null}
      {dialog?.is === 'payment' && dialog.m.invoice ? <AddPayment invoice={dialog.m.invoice} onClose={close} onDone={done} /> : null}
      {pdf ? <InvoicePdf i={pdf} onClose={() => setPdf(null)} /> : null}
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
  const mayRegenerate = useMayRegenerate();
  /* The day Generate invoice is enabled comes first; what else it waits for follows. */
  const day = b.status === 'APPROVED' ? m.expected_date : null;
  const waits = day ? m.blockers.filter((x) => !x.startsWith('Not due before ')) : m.blockers;
  const of = `${m.code}, ${batchText(b)}`;
  const change = m.quantity_change;
  const log = change ? (
    <button type="button" className="link-btn log" onClick={() => open('log')} aria-label={`Student count log: ${of}`}>
      {count(change.previous_quantity)} → {count(change.new_quantity)} by {change.changed_by_name}, {dateTime(change.changed_at)}
    </button>
  ) : null;
  return (
    <div className={`ms ${m.status}`}>
      <div className="ms-top">
        <Link to={`/invoicing/milestones/${m.id}`} aria-label={`${m.code}, ${m.name}, of ${batchText(b)}`}>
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
          {m.regenerate ? (
            <p className="ms-why">
              The fee was changed: now {inr(m.regenerate.total)}
              {Number(m.invoice.received) > 0 ? '. Reverse its payments to regenerate it' : ''}
            </p>
          ) : null}
          <div className="ms-acts">
            {mayRegenerate(m.invoice, m.regenerate) ? (
              <button type="button" className="btn sm" onClick={() => open('regenerate')} aria-label={`Regenerate invoice: ${of}`}>
                Regenerate invoice
              </button>
            ) : null}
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
                <InvoiceFiles id={m.invoice.id} of={of} />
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
          {!m.can_generate && m.blockers.length ? (
            <p id={why} className="ms-why" title={m.blockers.join('\n')}>
              {day ? (
                <>
                  {day > today() ? <b>Enabled on {date(day)}</b> : <>Date reached: {date(day)}</>}
                  {waits.length ? (day > today() ? ', if by then this is done:' : '. Enabled once this is done:') : ''}
                  {waits.length ? <br /> : null}
                </>
              ) : null}
              {waits[0]}
              {waits.length > 1 ? ` and ${waits.length - 1} more` : ''}
              {m.status === 'DUE' && m.blockers.some((x) => /^placement|document/i.test(x)) && can('batches.view') && can('verifications.create') ? (
                <>
                  {'. '}
                  <Link to={`/batches/${b.id}?tab=verifications`} aria-label={`Placement of ${batchText(b)}`}>
                    Enter placement
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          {b.status === 'APPROVED' && can('invoices.generate') ? (
            <button type="button" className="btn sm" onClick={() => open('generate')} disabled={!m.can_generate} aria-label={`Generate invoice: ${of}`} aria-describedby={m.can_generate ? undefined : why}>
              Generate invoice
            </button>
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
/*
 * Generate invoice shows what the invoice will print and lets it be put right first (OPEN_QUESTIONS Q-66): the student count, the
 * Batch-wise Order with its date, the client billed and its Engagement Order (Q-72). What is empty must be entered when the setting says so. All of it is
 * saved with the invoice, in one step: nothing is kept if the invoice is not issued.
 */
export function GenerateDialog({ milestoneId, title, onClose, onDone }: { milestoneId: string; title: string; onClose: () => void; onDone: (message: string, invoice: Invoice) => void }) {
  const details = useLoad<MilestoneDetails>(`/batch-milestones/${milestoneId}/details`);
  const d = details.data;
  if (!d)
    return (
      <Modal title={`Generate the invoice for ${title}`} onClose={onClose}>
        <p>{details.error ? details.error.message : 'Loading the invoice…'}</p>
      </Modal>
    );
  return <GenerateForm d={d} title={title} onClose={onClose} onDone={onDone} reload={details.reload} />;
}

type Refs = { client_po_number: string; client_po_date: string; engagement_order: string };
const REF_KEYS = ['client_po_number', 'client_po_date', 'engagement_order'] as const;

function GenerateForm({ d, title, onClose, onDone, reload }: { d: MilestoneDetails; title: string; onClose: () => void; onDone: (message: string, invoice: Invoice) => void; reload: () => void }) {
  const can = useCan();
  const r = d.references;
  const clients = useLoad<Client[]>('/clients', { active: true });
  const [start] = useState<Refs & { quantity: string; client_id: string }>(() => ({
    quantity: String(d.quantities.invoice),
    client_id: r.client?.id ?? '',
    client_po_number: r.client_po_number ?? r.suggested_batch_order?.number ?? '',
    client_po_date: r.client_po_date ?? (r.client_po_number ? null : r.suggested_batch_order?.date) ?? '',
    /* The client's order comes first (Q-72); the one typed for the batch only when the client has none. */
    engagement_order: r.client_engagement_order ?? r.engagement_order ?? '',
  }));
  const form = useForm({ ...start, reason: '', invoice_number: '', invoice_date: today() });
  const v = form.values;
  const next = useNextInvoice(form, d.milestone.id);
  const mayCount = can('invoices.update_quantity');
  /* The order issued here is printed while the batch has no order of the client. */
  const sarthiPo = !v.client_po_number.trim() ? r.purchase_order : null;
  const client = clients.data?.find((x) => x.id === v.client_id);
  const clientOrder = (client ? client.engagement_order : v.client_id === start.client_id ? r.client_engagement_order : null) ?? '';
  const otherClient = v.client_id !== start.client_id;
  /* The order of the client is printed while the batch has none of its own: then it need not be kept on the batch too. */
  const changed = REF_KEYS.filter((k) => v[k].trim() !== (r[k] ?? '') && !(k === 'engagement_order' && !r.engagement_order && v[k].trim() === clientOrder));
  const recount = v.quantity.trim() !== start.quantity;
  /* Like the server: a new count, and what replaces a value the batch has, need a reason; what fills an empty one, or is the client's order, does not. */
  const replaced = changed.filter((k) => r[k] != null && !(k === 'engagement_order' && v[k].trim() === clientOrder));
  const needReason = recount || replaced.length > 0 || (otherClient && !!r.client_id);

  /* Another count, or a client in another state, may change the amount. */
  const recalc = recount || otherClient;
  const typed = useSettled(recalc ? v.quantity.trim() : '', 250);
  const valid = /^[1-9]\d{0,6}$/.test(typed) ? typed : null;
  const forClient = otherClient ? v.client_id : '';
  const [preview, setPreview] = useState<{ p: QuantityPreview | null; error: string | null; client?: string }>({ p: null, error: null });
  useEffect(() => {
    if (!valid) {
      setPreview({ p: null, error: null });
      return undefined;
    }
    const stop = new AbortController();
    api
      .get<QuantityPreview>(`/batch-milestones/${d.milestone.id}/quantity-preview`, { quantity: valid, client_id: forClient || undefined }, stop.signal)
      .then((x) => setPreview({ p: x.data, error: null, client: forClient }))
      .catch((e: unknown) => {
        if (!stop.signal.aborted) setPreview({ p: null, error: e instanceof ApiError && e.status === 422 ? null : messageOf(e) });
      });
    return () => stop.abort();
  }, [valid, forClient, d.milestone.id]);
  const p = recalc && preview.client === forClient && preview.p?.quantity === Number(v.quantity.trim()) ? preview.p : null;
  const amounts = recalc ? p?.amounts ?? null : d.amounts;

  const engagementHint = clientOrder && v.engagement_order.trim() === clientOrder
    ? 'The one of the client. A change here is kept for this batch only.'
    : r.engagement_order && v.engagement_order.trim() === r.engagement_order
      ? 'The one entered for this batch.'
      : client && !clientOrder
        ? 'This client has no engagement order saved. Enter it here, or once for all in Company and Settings → Clients.'
        : 'Printed as entered, such as: work order number dated 09/12/2026.';
  return (
    <FormDialog
      title={`Generate the invoice for ${title}`}
      form={form}
      saveLabel="Generate invoice"
      size="wide"
      confirm
      onClose={onClose}
      check={(x) => {
        const wrong: Record<string, string> = checkNumber(x, next.data);
        if (!/^[1-9]\d{0,6}$/.test(x.quantity.trim())) wrong.quantity = 'Enter a positive whole number';
        else if (recalc && !p) wrong.quantity = 'Wait for the new amount to show';
        if (!x.client_id) wrong.client_id = clients.data && !clients.data.length ? 'Add a client first (Company and Settings → Clients)' : 'Choose the client';
        if (!x.engagement_order.trim()) wrong.engagement_order = 'Enter the Engagement Order: it is printed on the invoice';
        if (!x.client_po_number.trim() && !r.purchase_order) wrong.client_po_number = 'Enter the Batch-wise Order number: it is printed on the invoice';
        if (x.client_po_number.trim() && !x.client_po_date) wrong.client_po_date = 'Enter the date of the Batch-wise Order: it is printed on the invoice';
        if (!x.client_po_number.trim() && x.client_po_date) wrong.client_po_number = 'Enter the order number of this date';
        if (needReason && x.reason.trim().length < 3) wrong.reason = 'Reason is required (at least 3 characters)';
        return wrong;
      }}
      save={async () => {
        const body: Record<string, unknown> = { expected_total: amounts!.total, ...next.body };
        if (recount) body.quantity = Number(v.quantity.trim());
        if (otherClient) body.client_id = v.client_id;
        for (const k of changed) body[k] = v[k].trim() || null;
        if (needReason) body.reason = v.reason.trim();
        /* With the total on screen: if someone changed the count meanwhile, nothing is issued and the new amount is shown. */
        const res = await api.post<Invoice>(`/batch-milestones/${d.milestone.id}/invoices`, body).catch((e: unknown) => {
          reload();
          next.reload();
          throw e;
        });
        onDone(`${res.message}: ${res.data.invoice_number}`, res.data);
      }}
    >
      <p style={{ marginTop: 0 }}>Check what the invoice prints. A change made here is saved with the invoice, and kept in the log with your name.</p>
      <div className="form-grid">
        <NumberAndDate form={form} next={next} />
        <TextField
          form={form}
          name="quantity"
          label="Students to invoice"
          inputMode="numeric"
          required
          disabled={!mayCount}
          hint={mayCount ? `Now ${count(d.quantities.invoice)}. ${d.quantities.students_from && d.quantities.approved ? `${d.quantities.students_from} has ${count(d.quantities.approved)} students in this batch; this changes only this invoice.` : `The batch allows up to ${count(d.quantities.limit)}.`}` : 'Your role may not change the count.'}
        />
        <div />
        <TextField
          form={form}
          name="client_po_number"
          label="Batch-wise Order number"
          required={!r.purchase_order}
          maxLength={60}
          hint={sarthiPo ? `Printed now: purchase order ${sarthiPo.number} dated ${date(sarthiPo.date)}. Enter the client's order to print it instead.` : !r.client_po_number && r.suggested_batch_order && v.client_po_number === r.suggested_batch_order.number ? 'Filled in from the last batch that has one: change it if this batch has another order.' : 'The order of the client for this batch.'}
        />
        <TextField form={form} name="client_po_date" label="Batch-wise Order date" type="date" required={!sarthiPo} hint="Printed with the number: 6500000000 dated 02/12/2026." />
        <SelectField
          form={form}
          name="client_id"
          label="Client"
          required
          empty={v.client_id ? undefined : 'Choose the client'}
          options={(clients.data ?? (r.client ? [r.client] : [])).map((x) => ({ value: x.id, label: x.name }))}
          onPick={(id) => form.set('engagement_order', clients.data?.find((x) => x.id === id)?.engagement_order ?? (id === start.client_id ? r.engagement_order : null) ?? '')}
          hint={clients.error ? clients.error.message : 'The invoice is billed to this client. Its engagement order is filled in.'}
        />
        <TextField form={form} name="engagement_order" label="Engagement Order" required maxLength={200} hint={engagementHint} />
        {needReason ? <TextField form={form} name="reason" label="Reason for the change" rows={2} required wide maxLength={1000} hint="Needed for a new student count, or a client or order that replaces another." /> : null}
      </div>
      {p?.exceeds_limit ? (
        <div style={{ marginTop: 14 }}>
          <Notice tone="warn">
            This is more than the batch allows ({count(p.limit)}). {can('invoices.exceed_quantity') ? 'Your role may do this; it is recorded with your reason.' : 'Your role may not do this.'}
          </Notice>
        </div>
      ) : null}
      {preview.error ? <Notice tone="error">{preview.error}</Notice> : null}
      <table className="money-sum" style={{ marginTop: 14 }}>
        <tbody>
          <tr>
            <td>{d.milestone.name}</td>
            <td>{pct(d.milestone.percentage)}</td>
          </tr>
          <tr>
            <td>Students</td>
            <td>{count(recount && /^[1-9]\d{0,6}$/.test(v.quantity.trim()) ? Number(v.quantity.trim()) : d.quantities.invoice)}</td>
          </tr>
          <tr>
            <td>SAC code</td>
            <td>{d.sac_code ?? 'None'}</td>
          </tr>
          {amounts ? <AmountRows a={amounts} /> : (
            <tr>
              <td>Amount</td>
              <td>Calculating…</td>
            </tr>
          )}
        </tbody>
      </table>
      {d.sac_code ? null : <Notice tone="info">No SAC code is set, so the invoice is printed without one. It can be entered in the settings or on the course first.</Notice>}
      <p style={{ marginTop: 12 }}>The tax invoice is never changed afterwards, also not its number and date; a mistake is corrected by cancelling it with a reason.</p>
    </FormDialog>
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
  const [dialog, setDialog] = useState<'generate' | 'quantity' | 'payment' | 'pdf' | 'regenerate' | null>(null);
  const mayRegenerate = useMayRegenerate();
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
              sub={`${batchText(d.batch)}, ${d.course.name}, ${d.program.name}`}
              back={{ to: `/invoicing/batches?search=${batchSearch(d.batch)}`, label: 'Course invoicing' }}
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
                  {mayRegenerate(inv, d.regenerate) ? (
                    <button type="button" className="btn" onClick={() => setDialog('regenerate')}>
                      Regenerate invoice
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
            {inv && d.regenerate ? <OldAmount i={inv} r={d.regenerate} /> : null}
            <div className="cols wide-left">
              <div>
                <Card title="Eligibility">
                  <Details
                    items={[
                      ['Condition', m.eligibility_condition],
                      ['Share of the fee', pct(m.percentage)],
                      ['Expected date', date(m.expected_date)],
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
              <Card title="Placement" flush>
                <Table
                  caption="Placement of the batch"
                  rows={d.approvals}
                  rowKey={(a) => a.id}
                  empty=""
                  columns={[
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
            {dialog === 'generate' ? <GenerateDialog milestoneId={m.id} title={`${m.code} of ${batchText(d.batch)}`} onClose={close} onDone={(message, invoice) => { done(message); if (can('invoices.download')) setPdf(invoice); }} /> : null}
            {dialog === 'regenerate' && inv && d.regenerate ? <RegenerateDialog milestoneId={m.id} i={inv} r={d.regenerate} onClose={close} onDone={(message, invoice) => { done(message); if (can('invoices.download')) setPdf(invoice); }} /> : null}
            {dialog === 'quantity' ? <QuantityDialog milestoneId={m.id} title={`${m.code} of ${batchText(d.batch)}`} onClose={close} onDone={done} /> : null}
            {dialog === 'payment' && inv ? <AddPayment invoice={inv} onClose={close} onDone={done} /> : null}
            {pdf ? <InvoicePdf i={pdf} onClose={() => setPdf(null)} /> : null}
            {dialog === 'pdf' && inv ? <InvoicePdf i={inv} onClose={close} /> : null}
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
