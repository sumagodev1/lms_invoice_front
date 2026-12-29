import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type PageMeta } from '../api';
import { InvoiceFiles, InvoicePdf } from '../components/files';
import { FilterBar } from '../components/filters';
import { FormDialog, ReasonDialog, TextField, useForm, type Form } from '../components/form';
import { HistoryTable } from '../components/history';
import { InvoiceSheet } from '../components/invoice-sheet';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Card, Details, Notice, PageHead, Ready, useToast } from '../components/ui';
import { batchText, count, date, dateTime, inr, label, listed, pct, today } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { HistoryRow, Invoice, InvoiceFull, NextInvoice, Payment, Regeneration } from '../types';
import { AddPayment, PaymentTable } from './payments';

/* An invoice's badge: cancelled, or where its payment stands. */
const InvoiceStatus = ({ i }: { i: Invoice }) => <Badge status={i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status} />;

/* Invoices as a list. `short`: those of one milestone, where its batch is already named on the page. */
export function InvoiceTable({ rows, short, empty = 'No invoice yet.', totals }: { rows: Invoice[]; short?: boolean; empty?: string; totals?: { total: string; received: string; outstanding: string } }) {
  const can = useCan();
  const [pdf, setPdf] = useState<Invoice | null>(null);
  const batch: Column<Invoice>[] = [
    { key: 'batch', label: 'Batch and course', cell: (i) => (<>{batchText(i)}<small>{listed(i.course_name, i.centre_name)}</small></>) },
    { key: 'milestone', label: 'Milestone', nowrap: true, cell: (i) => (<>{i.milestone_code} {pct(i.percentage)}<small>{i.annexure_name}</small></>) },
  ];
  return (
    <>
      <Table
        caption="Invoices"
        pin
        rows={rows}
        rowKey={(i) => i.id}
        dim={(i) => i.status === 'CANCELLED'}
        empty={empty}
        total={totals ? { number: 'Total, without cancelled', total: inr(totals.total), received: inr(totals.received), outstanding: inr(totals.outstanding) } : undefined}
        columns={[
          { key: 'number', label: 'Invoice', cell: (i) => (<><Link to={`/invoices/${i.id}`}>{i.invoice_number}</Link><small>{date(i.invoice_date)}</small></>) },
          ...(short ? [] : batch),
          { key: 'quantity', label: 'Quantity', num: true, cell: (i) => count(i.quantity) },
          { key: 'total', label: 'Total', num: true, cell: (i) => inr(i.total_amount) },
          { key: 'received', label: 'Received', num: true, cell: (i) => inr(i.received) },
          { key: 'outstanding', label: 'Outstanding', num: true, cell: (i) => (i.status === 'CANCELLED' ? '–' : inr(i.outstanding)) },
          { key: 'status', label: 'Status and due date', nowrap: true, cell: (i) => (<><InvoiceStatus i={i} /><small>Due {date(i.due_date)}</small></>) },
          ...(can('invoices.download')
            ? [
                {
                  key: 'doc',
                  label: 'Document',
                  keep: true,
                  cell: (i: Invoice) => (
                    <div className="row-actions" style={{ flexWrap: 'nowrap' }}>
                      <button type="button" className="btn ghost sm" onClick={() => setPdf(i)}>
                        View
                      </button>
                      <InvoiceFiles id={i.id} of={i.invoice_number} />
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      {pdf ? <InvoicePdf i={pdf} onClose={() => setPdf(null)} /> : null}
    </>
  );
}

/* ── Invoice history (PRD §17) ─────────────────────────────────────────────────────────────────────────────────────── */
export function InvoiceList() {
  const filters = useFilters(['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'annexure_type_id', 'milestone_code', 'payment_status', 'batch_id']);
  const list = useLoad<Invoice[], PageMeta & { totals: { total: string; received: string; outstanding: string } }>('/invoices', { ...filters.values, page: filters.page });
  return (
    <>
      <PageHead title="Invoices" sub="Every tax invoice issued, with what was received against it. Cancelled invoices stay in the list with their number." />
      <FilterBar
        filters={filters}
        show={['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'annexure_type_id', 'milestone_code']}
        searchLabel="Search invoice, batch ID or name"
        dateLabel="Invoice date"
        extra={[{ key: 'payment_status', label: 'Status', all: 'All statuses', options: ['PAYMENT_PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'].map((value) => ({ value, label: label(value) })) }]}
      />
      <Ready of={list}>
        {(rows, meta) => (
          <>
            <InvoiceTable rows={rows} totals={meta?.totals} empty={filters.active ? 'No invoice matches these filters.' : 'No invoice has been generated yet.'} />
            <Pager meta={meta} onPage={filters.setPage} />
          </>
        )}
      </Ready>
    </>
  );
}

/* ── The number and date of an invoice, before it is issued (OPEN_QUESTIONS Q-77) ──────────────────────────────────────── */
type Numbered = { invoice_number: string; invoice_date: string };
/*
 * Filled in with the next number and today. The number follows the financial year of the date until the user types another one.
 * Only what the user changed is sent: an untouched number is given by the server when it issues, so two users never get the same.
 */
export function useNextInvoice<T extends Numbered>(form: Form<T>, milestoneId: string) {
  const { invoice_number, invoice_date } = form.values;
  const day = useRef(invoice_date);
  const next = useLoad<NextInvoice>(`/batch-milestones/${milestoneId}/next-invoice`, /^20\d\d-\d\d-\d\d$/.test(invoice_date) ? { date: invoice_date } : undefined);
  const given = useRef('');
  const proposed = next.data?.invoice_number;
  const { patch } = form;
  useEffect(() => {
    if (proposed === undefined || (invoice_number !== given.current && invoice_number !== '')) return;
    if (invoice_number !== proposed && given.current !== proposed) patch({ invoice_number: proposed } as Partial<T>);
    given.current = proposed;
  }, [proposed, invoice_number, patch]);
  const typed = invoice_number.trim();
  return {
    data: next.data,
    error: next.error,
    reload: next.reload,
    body: { ...(typed && typed !== proposed ? { invoice_number: typed } : {}), ...(invoice_date !== day.current ? { invoice_date } : {}) },
  };
}
export const checkNumber = (v: Numbered, next: NextInvoice | null): Record<string, string> => {
  const wrong: Record<string, string> = {};
  if (v.invoice_number.trim() ? !/^[A-Za-z0-9/-]{1,16}$/.test(v.invoice_number.trim()) : next) wrong.invoice_number = 'Enter at most 16 characters: letters, digits, / and - (GST rule)';
  if (!v.invoice_date) wrong.invoice_date = 'Enter the invoice date';
  else if (next && v.invoice_date > next.latest) wrong.invoice_date = 'The invoice date cannot be after today';
  else if (next?.earliest && v.invoice_date < next.earliest) wrong.invoice_date = `The invoice date cannot be before ${date(next.earliest)}, the day this milestone was reached`;
  return wrong;
};
export function NumberAndDate<T extends Numbered>({ form, next }: { form: Form<T>; next: ReturnType<typeof useNextInvoice<T>> }) {
  const f = form as unknown as Form<Numbered>;
  const typed = f.values.invoice_number.trim();
  return (
    <>
      <TextField
        form={f}
        name="invoice_number"
        label="Invoice No."
        required
        maxLength={16}
        hint={next.error ? next.error.message : next.data && typed && typed !== next.data.invoice_number ? `The next number would be ${next.data.invoice_number}.` : 'The next number. It can be changed; no other invoice may have it.'}
      />
      <TextField form={f} name="invoice_date" label="Invoice date" type="date" required hint={next.data?.earliest ? `From ${date(next.data.earliest)} to today. The due date is counted from it.` : 'Not after today. The due date is counted from it.'} />
    </>
  );
}

/* ── Regenerate: the fee of the batch was changed after the invoice was issued ─────────────────────────────────────────── */
type Issued = { id: string; invoice_number: string; total_amount: string; received: string };
export const useMayRegenerate = () => {
  const can = useCan();
  return (i: Issued | null | undefined, r: Regeneration | null | undefined): r is Regeneration => Boolean(i && r && Number(i.received) === 0 && can('invoices.cancel') && can('invoices.generate'));
};
export function OldAmount({ i, r }: { i: Issued; r: Regeneration }) {
  return (
    <Notice tone="warn">
      {i.invoice_number} still has the earlier amount, {inr(i.total_amount)}. With the present fee of the batch it is {inr(r.total)}.
      {Number(i.received) > 0 ? ' Reverse its payments before it can be regenerated.' : ''}
    </Notice>
  );
}
export function RegenerateDialog({ milestoneId, i, r, onClose, onDone }: { milestoneId: string; i: Issued; r: Regeneration; onClose: () => void; onDone: (message: string, invoice: Invoice) => void }) {
  const form = useForm({ reason: '', invoice_number: '', invoice_date: today() });
  const next = useNextInvoice(form, milestoneId);
  return (
    <FormDialog
      title={`Regenerate ${i.invoice_number}`}
      form={form}
      saveLabel="Regenerate invoice"
      onClose={onClose}
      check={(v) => ({ ...checkNumber(v, next.data), ...(v.reason.trim().length < 3 ? { reason: 'Reason is required (at least 3 characters)' } : {}) })}
      save={async () => {
        const res = await api.post<Invoice>(`/invoices/${i.id}/regenerate`, { reason: form.values.reason.trim(), expected_total: r.total, ...next.body }).catch((e: unknown) => {
          next.reload();
          throw e;
        });
        onDone(`${res.message}: ${res.data.invoice_number}`, res.data);
      }}
    >
      <div className="dialog-text">
          <table className="money-sum" aria-label="Before and after">
            <tbody>
              <tr>
                <td>Fee</td>
                <td>
                  {inr(r.previous_fee)} → {inr(r.fee_per_student)}
                </td>
              </tr>
              <tr>
                <td>Students</td>
                <td>{r.previous_quantity === r.quantity ? count(r.quantity) : `${count(r.previous_quantity)} → ${count(r.quantity)}`}</td>
              </tr>
              <tr className="sum">
                <td>Total with GST</td>
                <td>
                  {inr(i.total_amount)} → {inr(r.total)}
                </td>
              </tr>
            </tbody>
          </table>
          <p style={{ marginTop: 12 }}>{i.invoice_number} is cancelled and a new invoice is issued at once, with the number and date below. This cannot be undone. Both stay in the history, with your reason and the amounts.</p>
      </div>
      <div className="form-grid">
        <NumberAndDate form={form} next={next} />
        <TextField form={form} name="reason" label="Reason" rows={3} required wide maxLength={1000} />
      </div>
    </FormDialog>
  );
}

/* ── One invoice ───────────────────────────────────────────────────────────────────────────────────────────────────── */
export function InvoicePage() {
  const { id } = useParams();
  const can = useCan();
  const toast = useToast();
  const invoice = useLoad<InvoiceFull>(`/invoices/${id}`);
  const payments = useLoad<{ payments: Payment[] }>(can('payments.view') ? `/invoices/${id}/payments` : null);
  const history = useLoad<{ changes: HistoryRow[] }>(can('invoices.view_history') ? `/invoices/${id}/history` : null);
  const [dialog, setDialog] = useState<'payment' | 'cancel' | 'pdf' | 'regenerate' | null>(null);
  const mayRegenerate = useMayRegenerate();
  const go = useNavigate();
  const close = () => setDialog(null);
  const reload = () => {
    invoice.reload();
    payments.reload();
    history.reload();
  };
  return (
    <Ready of={invoice}>
      {(i) => {
        const issued = i.status === 'ISSUED';
        const c = i.content;
        return (
          <>
            <PageHead
              title={i.invoice_number}
              sub={`Tax invoice of ${date(i.invoice_date)} for ${batchText(i)}, ${i.milestone_code}`}
              back={{ to: '/invoices', label: 'Invoices' }}
              actions={
                <>
                  <InvoiceStatus i={i} />
                  {can('invoices.download') ? (
                    <>
                      <button type="button" className="btn ghost" onClick={() => setDialog('pdf')}>
                        View PDF
                      </button>
                      <InvoiceFiles id={i.id} className="btn ghost" />
                    </>
                  ) : null}
                  {issued && mayRegenerate(i, i.regenerate) ? (
                    <button type="button" className="btn" onClick={() => setDialog('regenerate')}>
                      Regenerate invoice
                    </button>
                  ) : null}
                  {issued && can('invoices.cancel') ? (
                    <button type="button" className="btn danger" onClick={() => setDialog('cancel')}>
                      Cancel invoice
                    </button>
                  ) : null}
                  {issued && Number(i.outstanding) > 0 && can('payments.add') ? (
                    <button type="button" className="btn" onClick={() => setDialog('payment')}>
                      Add payment
                    </button>
                  ) : null}
                </>
              }
            />
            {issued && i.regenerate ? <OldAmount i={i} r={i.regenerate} /> : null}
            {!issued ? (
              <Notice tone="info">
                Cancelled on {dateTime(i.cancelled_at)} by {i.cancelled_by_name ?? '–'}. Reason: {i.cancel_reason}
              </Notice>
            ) : null}
            {i.replaces_invoice_id ? (
              <Notice tone="info">
                This invoice replaces <Link to={`/invoices/${i.replaces_invoice_id}`}>{c.replaces?.invoice_number ?? 'a cancelled invoice'}</Link>.
              </Notice>
            ) : null}
            <div className="cols wide-left invoice">
              <InvoiceSheet id={i.id} c={c} cancelled={!issued} />
              <div>
                <Card title="Payment">
                  <table className="money-sum">
                    <tbody>
                      <tr>
                        <td>Total amount</td>
                        <td>{inr(i.total_amount)}</td>
                      </tr>
                      <tr>
                        <td>Received</td>
                        <td>{inr(i.received)}</td>
                      </tr>
                      {issued ? (
                        <tr className="sum">
                          <td>Outstanding</td>
                          <td>{inr(i.outstanding)}</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                  <p className="muted small" style={{ marginTop: 10 }}>
                    Due on {date(i.due_date)}
                  </p>
                </Card>
                <Card title="Belongs to">
                  <Details
                    items={[
                      ['Batch', can('batches.view') ? <Link key="b" to={`/batches/${i.batch_id}`}>{batchText(i)}</Link> : batchText(i)],
                      ['Milestone', <Link key="m" to={`/invoicing/milestones/${i.milestone_id}`}>{`${i.milestone_code}: ${i.milestone_name}, ${pct(i.percentage)}`}</Link>],
                      ['Annexure', i.annexure_name],
                      ['Course', i.course_name],
                      i.centre_name ? ['Centre', i.centre_name] : null,
                      ['Program', i.program_name],
                      ['Issued', `${dateTime(i.created_at)} ${i.auto_issued ? 'automatically' : `by ${i.created_by_name ?? '–'}`}`],
                    ]}
                  />
                </Card>
              </div>
            </div>
            {can('payments.view') ? (
              <Card title="Payments" sub="Each payment stays as it was recorded; a correction is a reversal and a new payment." flush>
                <Ready of={payments}>{(p) => <PaymentTable rows={p.payments} onChanged={reload} short empty="No payment has been recorded on this invoice." />}</Ready>
              </Card>
            ) : null}
            {can('invoices.view_history') ? (
              <Card title="History" flush>
                <Ready of={history}>{(h) => <HistoryTable rows={h.changes} caption="History of the invoice" />}</Ready>
              </Card>
            ) : null}
            {dialog === 'payment' ? <AddPayment invoice={i} onClose={close} onDone={(m) => { toast(m); reload(); }} /> : null}
            {dialog === 'pdf' ? <InvoicePdf i={i} onClose={close} /> : null}
            {dialog === 'regenerate' && i.regenerate ? <RegenerateDialog milestoneId={i.milestone_id} i={i} r={i.regenerate} onClose={close} onDone={(m, next) => { toast(m); go(`/invoices/${next.id}`); }} /> : null}
            {dialog === 'cancel' ? (
              <ReasonDialog
                title={`Cancel ${i.invoice_number}`}
                text="The invoice keeps its number and its PDF, marked as cancelled, and this cannot be taken back. The milestone can then be invoiced again."
                saveLabel="Cancel invoice"
                danger
                onClose={close}
                save={async (reason) => {
                  toast((await api.post(`/invoices/${i.id}/cancel`, { reason })).message);
                  reload();
                }}
              />
            ) : null}
          </>
        );
      }}
    </Ready>
  );
}
