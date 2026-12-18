import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type PageMeta } from '../api';
import { DownloadButton, PdfDialog } from '../components/files';
import { FilterBar } from '../components/filters';
import { ReasonDialog } from '../components/form';
import { HistoryTable } from '../components/history';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Card, Details, Notice, PageHead, Ready, useToast } from '../components/ui';
import { count, date, dateTime, inr, label, pct } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { HistoryRow, Invoice, InvoiceFull, Payment } from '../types';
import { AddPayment, PaymentTable } from './payments';

/* An invoice's badge: cancelled, or where its payment stands. */
const InvoiceStatus = ({ i }: { i: Invoice }) => <Badge status={i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status} />;

/* Invoices as a list. `short`: those of one milestone, where its batch is already named on the page. */
export function InvoiceTable({ rows, short, empty = 'No invoice yet.', totals }: { rows: Invoice[]; short?: boolean; empty?: string; totals?: { total: string; received: string; outstanding: string } }) {
  const can = useCan();
  const [pdf, setPdf] = useState<Invoice | null>(null);
  const batch: Column<Invoice>[] = [
    { key: 'batch', label: 'Batch and course', cell: (i) => (<>{i.batch_name}<small>{i.course_name}</small></>) },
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
  const filters = useFilters(['search', 'from', 'to', 'program_id', 'course_id', 'annexure_type_id', 'milestone_code', 'payment_status', 'batch_id']);
  const list = useLoad<Invoice[], PageMeta & { totals: { total: string; received: string; outstanding: string } }>('/invoices', { ...filters.values, page: filters.page });
  return (
    <>
      <PageHead title="Invoices" sub="Every tax invoice issued, with what was received against it. Cancelled invoices stay in the list with their number." />
      <FilterBar
        filters={filters}
        show={['search', 'from', 'to', 'program_id', 'course_id', 'annexure_type_id', 'milestone_code']}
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

/* ── One invoice ───────────────────────────────────────────────────────────────────────────────────────────────────── */
export function InvoicePage() {
  const { id } = useParams();
  const can = useCan();
  const toast = useToast();
  const invoice = useLoad<InvoiceFull>(`/invoices/${id}`);
  const payments = useLoad<{ payments: Payment[] }>(can('payments.view') ? `/invoices/${id}/payments` : null);
  const history = useLoad<{ changes: HistoryRow[] }>(can('invoices.view_history') ? `/invoices/${id}/history` : null);
  const [dialog, setDialog] = useState<'payment' | 'cancel' | 'pdf' | null>(null);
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
            <div className="cols wide-left">
              <Card title="Invoice">
                <Details
                  items={[
                    ['Batch', can('batches.view') ? <Link key="b" to={`/batches/${i.batch_id}`}>{i.batch_name}</Link> : i.batch_name],
                    ['Course', i.course_name],
                    ['Program', i.program_name],
                    ['Milestone', <Link key="m" to={`/invoicing/milestones/${i.milestone_id}`}>{`${i.milestone_code}: ${i.milestone_name}`}</Link>],
                    ['Annexure', i.annexure_name],
                    ['Due date', date(i.due_date)],
                    ['PO reference', i.po_reference],
                    ['SAC code', c.sac_code],
                    ['Created', `${dateTime(i.created_at)} by ${i.created_by_name ?? '–'}`],
                  ]}
                />
                <h3>Description</h3>
                <p>{c.line.description}</p>
                <h3>Parties</h3>
                <Details
                  items={[
                    ['Supplier', c.seller.name],
                    ['Supplier GSTIN', c.seller.gstin],
                    ['Billed to', c.buyer.name],
                    ['GSTIN', c.buyer.gstin],
                  ]}
                />
              </Card>
              <Card title="Amounts">
                <table className="money-sum">
                  <tbody>
                    <tr>
                      <td>
                        {count(i.quantity)} × {inr(i.unit_price)} × {pct(i.percentage)}
                      </td>
                      <td>{inr(i.taxable_amount)}</td>
                    </tr>
                    {i.supply_type === 'INTRA_STATE' ? (
                      <>
                        <tr>
                          <td>CGST {pct(c.tax.cgst_rate)}</td>
                          <td>{inr(i.cgst_amount)}</td>
                        </tr>
                        <tr>
                          <td>SGST {pct(c.tax.sgst_rate)}</td>
                          <td>{inr(i.sgst_amount)}</td>
                        </tr>
                      </>
                    ) : i.supply_type === 'INTER_STATE' ? (
                      <tr>
                        <td>IGST {pct(c.tax.igst_rate)}</td>
                        <td>{inr(i.igst_amount)}</td>
                      </tr>
                    ) : (
                      <tr>
                        <td>{label(i.supply_type)}</td>
                        <td>{inr(i.gst_amount)}</td>
                      </tr>
                    )}
                    <tr className="sum">
                      <td>Total</td>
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
                  {c.amount_in_words}
                </p>
              </Card>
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
