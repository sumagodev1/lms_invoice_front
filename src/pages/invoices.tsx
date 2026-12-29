import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type PageMeta } from '../api';
import { DownloadButton, PdfDialog } from '../components/files';
import { FilterBar } from '../components/filters';
import { ReasonDialog } from '../components/form';
import { HistoryTable } from '../components/history';
import { InvoiceSheet } from '../components/invoice-sheet';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Card, Details, Notice, PageHead, Ready, useToast } from '../components/ui';
import { count, date, dateTime, inr, label, listed, pct } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { HistoryRow, Invoice, InvoiceFull, Payment, Regeneration } from '../types';
import { AddPayment, PaymentTable } from './payments';

/* An invoice's badge: cancelled, or where its payment stands. */
const InvoiceStatus = ({ i }: { i: Invoice }) => <Badge status={i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status} />;

/* Invoices as a list. `short`: those of one milestone, where its batch is already named on the page. */
export function InvoiceTable({ rows, short, empty = 'No invoice yet.', totals }: { rows: Invoice[]; short?: boolean; empty?: string; totals?: { total: string; received: string; outstanding: string } }) {
  const can = useCan();
  const [pdf, setPdf] = useState<Invoice | null>(null);
  const batch: Column<Invoice>[] = [
    { key: 'batch', label: 'Batch and course', cell: (i) => (<>{i.batch_name}<small>{listed(i.course_name, i.centre_name)}</small></>) },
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
          { key: 'due', label: 'Due date', nowrap: true, cell: (i) => date(i.due_date) },
          { key: 'status', label: 'Status', cell: (i) => <InvoiceStatus i={i} /> },
          ...(can('invoices.download')
            ? [
                {
                  key: 'doc',
                  label: 'Document',
                  cell: (i: Invoice) => (
                    <div className="row-actions" style={{ flexWrap: 'nowrap' }}>
                      <button type="button" className="btn ghost sm" onClick={() => setPdf(i)}>
                        View
                      </button>
                      <DownloadButton path={`/invoices/${i.id}/download`} icon={`Download ${i.invoice_number}`} />
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      {pdf ? <PdfDialog title={`Tax invoice ${pdf.invoice_number}`} path={`/invoices/${pdf.id}/download`} query={{ inline: true }} onClose={() => setPdf(null)} /> : null}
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
        searchLabel="Search invoice or batch"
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
export function RegenerateDialog({ i, r, onClose, onDone }: { i: Issued; r: Regeneration; onClose: () => void; onDone: (message: string, invoice: Invoice) => void }) {
  return (
    <ReasonDialog
      title={`Regenerate ${i.invoice_number}`}
      text={
        <>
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
          <p style={{ marginTop: 12 }}>{i.invoice_number} is cancelled and a new invoice is issued at once, with a new number and the date of today. This cannot be undone. Both stay in the history, with your reason and the amounts.</p>
        </>
      }
      saveLabel="Regenerate invoice"
      onClose={onClose}
      save={async (reason) => {
        const res = await api.post<Invoice>(`/invoices/${i.id}/regenerate`, { reason, expected_total: r.total });
        onDone(`${res.message}: ${res.data.invoice_number}`, res.data);
      }}
    />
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
              sub={`Tax invoice of ${date(i.invoice_date)} for ${i.batch_name}, ${i.milestone_code}`}
              back={{ to: '/invoices', label: 'Invoices' }}
              actions={
                <>
                  <InvoiceStatus i={i} />
                  {can('invoices.download') ? (
                    <>
                      <button type="button" className="btn ghost" onClick={() => setDialog('pdf')}>
                        View PDF
                      </button>
                      <DownloadButton path={`/invoices/${i.id}/download`} className="btn ghost">
                        Download
                      </DownloadButton>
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
                      ['Batch', can('batches.view') ? <Link key="b" to={`/batches/${i.batch_id}`}>{i.batch_name}</Link> : i.batch_name],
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
            {dialog === 'pdf' ? <PdfDialog title={`Tax invoice ${i.invoice_number}`} path={`/invoices/${i.id}/download`} query={{ inline: true }} onClose={close} /> : null}
            {dialog === 'regenerate' && i.regenerate ? <RegenerateDialog i={i} r={i.regenerate} onClose={close} onDone={(m, next) => { toast(m); go(`/invoices/${next.id}`); }} /> : null}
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
