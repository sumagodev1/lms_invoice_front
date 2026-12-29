import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { DownloadButton, PdfDialog } from '../components/files';
import { FilterBar } from '../components/filters';
import { ReasonDialog } from '../components/form';
import { Pager, Table } from '../components/table';
import { Badge, Card, Details, Notice, PageHead, Ready, useToast } from '../components/ui';
import { batchText, count, date, dateTime, inr, label, listed } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { PurchaseOrder } from '../types';

/* ── PO history (PRD §11.5, §16) ───────────────────────────────────────────────────────────────────────────────────── */
export function PurchaseOrderList() {
  const can = useCan();
  const filters = useFilters(['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'annexure_type_id', 'status']);
  const list = useLoad<PurchaseOrder[]>('/purchase-orders', { ...filters.values, page: filters.page });
  const [pdf, setPdf] = useState<PurchaseOrder | null>(null);
  return (
    <>
      <PageHead
        title="Purchase Orders"
        sub="Every purchase order generated. A new one is generated from its batch."
        actions={
          can('purchase_orders.generate') && can('batches.view') ? (
            <Link className="btn ghost" to="/batches?status=APPROVED">
              Choose a batch
            </Link>
          ) : null
        }
      />
      <FilterBar
        filters={filters}
        show={['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'annexure_type_id']}
        searchLabel="Search PO or batch"
        dateLabel="PO date"
        extra={[{ key: 'status', label: 'Status', all: 'All statuses', options: ['ISSUED', 'CANCELLED'].map((value) => ({ value, label: label(value) })) }]}
      />
      <Ready of={list}>
        {(rows, meta) => (
          <>
            <Table
              caption="Purchase orders"
              pin
              rows={rows}
              rowKey={(p) => p.id}
              dim={(p) => p.status === 'CANCELLED'}
              empty={filters.active ? 'No purchase order matches these filters.' : 'No purchase order has been generated yet.'}
              columns={[
                { key: 'number', label: 'PO number', cell: (p) => (<><Link to={`/purchase-orders/${p.id}`}>{p.po_number}</Link><small>{date(p.po_date)}</small></>) },
                { key: 'batch', label: 'Batch and course', cell: (p) => (<>{batchText(p)}<small>{listed(p.course_name, p.centre_name)}</small></>) },
                { key: 'annexure', label: 'Annexure', nowrap: true, cell: (p) => p.annexure_name },
                { key: 'quantity', label: 'Quantity', num: true, cell: (p) => count(p.quantity) },
                { key: 'taxable', label: 'Taxable', num: true, cell: (p) => inr(p.taxable_amount) },
                { key: 'gst', label: 'GST', num: true, cell: (p) => inr(p.gst_amount) },
                { key: 'total', label: 'Total', num: true, cell: (p) => inr(p.total_amount) },
                { key: 'status', label: 'Status', cell: (p) => <Badge status={p.status} /> },
                ...(can('purchase_orders.download')
                  ? [
                      {
                        key: 'doc',
                        label: 'Document',
                        cell: (p: PurchaseOrder) => (
                          <div className="row-actions" style={{ flexWrap: 'nowrap' }}>
                            <button type="button" className="btn ghost sm" onClick={() => setPdf(p)}>
                              View
                            </button>
                            <DownloadButton path={`/purchase-orders/${p.id}/download`} icon={`Download ${p.po_number}`} />
                          </div>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            <Pager meta={meta} onPage={filters.setPage} />
          </>
        )}
      </Ready>
      {pdf ? <PdfDialog title={pdf.po_number} path={`/purchase-orders/${pdf.id}/download`} query={{ inline: true }} onClose={() => setPdf(null)} /> : null}
    </>
  );
}

/* ── One PO ────────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function PurchaseOrderPage() {
  const { id } = useParams();
  const can = useCan();
  const toast = useToast();
  const order = useLoad<PurchaseOrder>(`/purchase-orders/${id}`);
  const [dialog, setDialog] = useState<'pdf' | 'cancel' | null>(null);
  const close = () => setDialog(null);
  return (
    <Ready of={order}>
      {(p) => (
        <>
          <PageHead
            title={p.po_number}
            sub={`Purchase order of ${date(p.po_date)} for ${batchText(p)}`}
            back={{ to: '/purchase-orders', label: 'Purchase orders' }}
            actions={
              <>
                <Badge status={p.status} />
                {p.status === 'ISSUED' && can('purchase_orders.cancel') ? (
                  <button type="button" className="btn danger" onClick={() => setDialog('cancel')}>
                    Cancel PO
                  </button>
                ) : null}
                {can('purchase_orders.download') ? (
                  <>
                    <DownloadButton path={`/purchase-orders/${p.id}/download`} className="btn ghost">
                      Download
                    </DownloadButton>
                    <button type="button" className="btn" onClick={() => setDialog('pdf')}>
                      View PDF
                    </button>
                  </>
                ) : null}
              </>
            }
          />
          {p.status === 'CANCELLED' ? (
            <Notice tone="info">
              Cancelled on {dateTime(p.cancelled_at)} by {p.cancelled_by_name ?? '–'}. Reason: {p.cancel_reason}
            </Notice>
          ) : null}
          <div className="cols wide-left">
            <Card title="Purchase order">
              <Details
                items={[
                  ['Batch', can('batches.view') ? <Link key="b" to={`/batches/${p.batch_id}`}>{batchText(p)}</Link> : batchText(p)],
                  ['Course', p.course_name],
                  p.centre_name ? ['Centre', p.centre_name] : null,
                  ['Program', p.program_name],
                  ['Annexure', p.annexure_name],
                  ['Template', `${p.template_name}, version ${p.template_version}`],
                  ['Created', `${dateTime(p.created_at)} by ${p.created_by_name ?? '–'}`],
                ]}
              />
            </Card>
            <Card title="Amounts">
              <table className="money-sum">
                <tbody>
                  <tr>
                    <td>Quantity</td>
                    <td>{count(p.quantity)}</td>
                  </tr>
                  <tr>
                    <td>Taxable amount</td>
                    <td>{inr(p.taxable_amount)}</td>
                  </tr>
                  <tr>
                    <td>GST</td>
                    <td>{inr(p.gst_amount)}</td>
                  </tr>
                  <tr className="sum">
                    <td>Total</td>
                    <td>{inr(p.total_amount)}</td>
                  </tr>
                </tbody>
              </table>
            </Card>
          </div>
          {dialog === 'pdf' ? <PdfDialog title={p.po_number} path={`/purchase-orders/${p.id}/download`} query={{ inline: true }} onClose={close} /> : null}
          {dialog === 'cancel' ? (
            <ReasonDialog
              title={`Cancel ${p.po_number}`}
              text="The PO keeps its number and its PDF, marked as cancelled, and this cannot be taken back. A new PO can then be generated for the batch."
              saveLabel="Cancel PO"
              danger
              onClose={close}
              save={async (reason) => {
                toast((await api.post(`/purchase-orders/${p.id}/cancel`, { reason })).message);
                order.reload();
              }}
            />
          ) : null}
        </>
      )}
    </Ready>
  );
}
