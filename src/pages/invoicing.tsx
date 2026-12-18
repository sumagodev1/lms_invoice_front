import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, messageOf } from '../api';
import { PdfDialog } from '../components/files';
import { FilterBar } from '../components/filters';
import { ConfirmDialog, FormDialog, TextField, useForm } from '../components/form';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Card, Details, Notice, PageHead, Ready, useToast } from '../components/ui';
import { count, date, dateTime, inr, label, pct } from '../format';
import { useFilters, useLoad, useSettled } from '../hooks';
import { useCan } from '../session';
import type { GridBatch, GridMilestone, Invoice, MilestoneDetails, QuantityChange, QuantityPreview } from '../types';
import { StillNeeded } from './batches';
import { InvoiceTable } from './invoices';
import { AddPayment, PaymentTable } from './payments';

const STATUSES = ['NOT_DUE', 'UPCOMING', 'DUE', 'GENERATED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'NOT_ELIGIBLE', 'CANCELLED'];

/* ── The batch-wise grid with one column per milestone (PRD §8.2–8.5) ──────────────────────────────────────────────── */
export function InvoicingGrid() {
  const can = useCan();
  const toast = useToast();
  const filters = useFilters(['search', 'program_id', 'course_id', 'annexure_type_id', 'milestone_status']);
  const list = useLoad<GridBatch[], { page: number; limit: number; total: number; totalPages: number; max_milestones: number }>('/invoicing/batches', { ...filters.values, page: filters.page });
  const [generate, setGenerate] = useState<{ b: GridBatch; m: GridMilestone } | null>(null);
  const [pdf, setPdf] = useState<{ id: string; invoice_number: string } | null>(null);
  return (
    <>
      <PageHead title="Batch-wise Invoicing" sub="Each batch with its own milestones. A milestone can be invoiced when it is due and everything it needs is approved." />
      <FilterBar
        filters={filters}
        show={['search', 'program_id', 'course_id', 'annexure_type_id']}
        searchLabel="Search batch or course"
        extra={[{ key: 'milestone_status', label: 'Milestone status', all: 'Any status', options: STATUSES.map((value) => ({ value, label: label(value) })) }]}
      />
      <Ready of={list}>
        {(rows, meta) => {
          const columns: Column<GridBatch>[] = [
            {
              key: 'batch',
              label: 'Batch',
              cell: (b) => (
                <>
                  {can('batches.view') ? <Link to={`/batches/${b.id}`}>{b.name}</Link> : <b>{b.name}</b>}
                  <small>{b.course_name}</small>
                  <small>{b.program_name}</small>
                  <small className="on-phone">
                    {b.annexure_name}, {date(b.start_date)} to {date(b.end_date)}, {count(b.batch_quantity)} students
                  </small>
                </>
              ),
            },
            { key: 'annexure', label: 'Annexure', nowrap: true, wide: true, cell: (b) => (<>{b.annexure_name}{b.status === 'CANCELLED' ? <small><Badge status="CANCELLED" /></small> : null}</>) },
            { key: 'dates', label: 'Start and end', nowrap: true, wide: true, cell: (b) => (<>{date(b.start_date)}<small>{date(b.end_date)}</small></>) },
            { key: 'quantity', label: 'Quantity', num: true, wide: true, cell: (b) => (<>{count(b.batch_quantity)}{b.approved_quantity !== null ? <small>{count(b.approved_quantity)} approved</small> : null}</>) },
            ...Array.from({ length: meta?.max_milestones ?? 0 }, (_, i): Column<GridBatch> => ({
              key: `m${i}`,
              label: `Milestone ${i + 1}`,
              cell: (b) => {
                const m = b.milestones[i];
                return m ? <MilestoneCell b={b} m={m} onGenerate={() => setGenerate({ b, m })} onPdf={() => m.invoice && setPdf(m.invoice)} /> : <span className="muted">No milestone</span>;
              },
            })),
          ];
          return (
            <>
              <Table caption="Batch-wise invoicing" pin columns={columns} rows={rows} rowKey={(b) => b.id} dim={(b) => b.status === 'CANCELLED'} empty={filters.active ? 'No batch matches these filters.' : 'No approved batch has milestones yet.'} />
              <Pager meta={meta} onPage={filters.setPage} />
            </>
          );
        }}
      </Ready>
      {generate ? (
        <GenerateDialog
          milestoneId={generate.m.id}
          title={`${generate.m.code} of ${generate.b.name}`}
          onClose={() => setGenerate(null)}
          onDone={(message, invoice) => {
            toast(message);
            list.reload();
            if (can('invoices.download')) setPdf(invoice);
          }}
        />
      ) : null}
      {pdf ? <PdfDialog title={`Tax invoice ${pdf.invoice_number}`} path={`/invoices/${pdf.id}/download`} query={{ inline: true }} onClose={() => setPdf(null)} /> : null}
    </>
  );
}

function MilestoneCell({ b, m, onGenerate, onPdf }: { b: GridBatch; m: GridMilestone; onGenerate: () => void; onPdf: () => void }) {
  const can = useCan();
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
      <p>{m.name}</p>
      {m.invoice ? (
        <>
          <p>
            {m.invoice.invoice_number}
            <br />
            {inr(m.invoice.total_amount)}
            {m.status !== 'PAID' ? `, ${inr(m.invoice.outstanding)} open` : ''}
          </p>
          {can('invoices.download') ? (
            <button type="button" className="btn ghost sm" onClick={onPdf}>
              View invoice
            </button>
          ) : null}
        </>
      ) : m.not_eligible_reason ? (
        <p>{m.not_eligible_reason}</p>
      ) : (
        <>
          <p>
            Expected {date(m.expected_date)}, {count(m.invoice_quantity)} {m.invoice_quantity === 1 ? 'student' : 'students'}
          </p>
          {m.can_generate && can('invoices.generate') ? (
            <button type="button" className="btn sm" onClick={onGenerate}>
              Generate invoice
            </button>
          ) : m.status === 'DUE' && m.blockers.length ? (
            <p title={m.blockers.join('\n')}>
              {m.blockers[0]}
              {m.blockers.length > 1 ? ` and ${m.blockers.length - 1} more` : ''}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/* Shows what the invoice will say before it is issued: an issued invoice is never changed. */
export function GenerateDialog({ milestoneId, title, onClose, onDone }: { milestoneId: string; title: string; onClose: () => void; onDone: (message: string, invoice: Invoice) => void }) {
  const details = useLoad<MilestoneDetails>(`/batch-milestones/${milestoneId}/details`);
  const d = details.data;
  return (
    <ConfirmDialog
      title={`Generate the invoice for ${title}?`}
      yes="Generate invoice"
      onClose={onClose}
      save={async () => {
        const r = await api.post<Invoice>(`/batch-milestones/${milestoneId}/invoices`);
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
                <td>Invoice quantity</td>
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
              back={{ to: `/invoicing/batches?search=${encodeURIComponent(d.batch.name)}`, label: 'Batch-wise invoicing' }}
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
                      ['Verifications needed', m.required_verifications.map(label).join(', ')],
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
                        Change invoice quantity
                      </button>
                    ) : null
                  }
                >
                  <Details
                    items={[
                      ['Batch quantity', count(d.quantities.original)],
                      ['Approved candidates', count(d.quantities.approved)],
                      ['Invoice quantity', `${count(d.quantities.invoice)}${d.quantities.source === 'DEFAULT' ? '' : ' (changed by hand)'}`],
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
              <Card title="Quantity changes" flush>
                <QuantityHistory rows={d.quantity_history} />
              </Card>
            ) : null}
            {dialog === 'generate' ? <GenerateDialog milestoneId={m.id} title={`${m.code} of ${d.batch.name}`} onClose={close} onDone={done} /> : null}
            {dialog === 'quantity' ? <QuantityDialog d={d} onClose={close} onDone={done} /> : null}
            {dialog === 'payment' && inv ? <AddPayment invoice={inv} onClose={close} onDone={done} /> : null}
            {dialog === 'pdf' && inv ? <PdfDialog title={`Tax invoice ${inv.invoice_number}`} path={`/invoices/${inv.id}/download`} query={{ inline: true }} onClose={close} /> : null}
          </>
        );
      }}
    </Ready>
  );
}

/* A new invoice quantity with its new amounts, worked out by the server as it is typed (PRD §9.4). */
function QuantityDialog({ d, onClose, onDone }: { d: MilestoneDetails; onClose: () => void; onDone: (message: string) => void }) {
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
      title={`Invoice quantity of ${d.milestone.code}, ${d.batch.name}`}
      form={form}
      saveLabel="Change quantity"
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
        <TextField form={form} name="quantity" label="Invoice quantity" inputMode="numeric" required hint={`Now ${count(d.quantities.invoice)}. The batch allows up to ${count(d.quantities.limit)}.`} />
        <div />
        <TextField form={form} name="reason" label="Reason" rows={2} required wide maxLength={1000} />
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
    caption="Quantity changes"
    rows={rows}
    rowKey={(q) => String(q.id)}
    empty="The invoice quantity was never changed."
    columns={[
      { key: 'when', label: 'When', nowrap: true, cell: (q) => dateTime(q.changed_at) },
      ...(withCode ? [{ key: 'code', label: 'Milestone', cell: (q: QuantityChange) => q.milestone_code ?? '–' }] : []),
      { key: 'quantity', label: 'Quantity', num: true, cell: (q) => `${count(q.previous_quantity)} → ${count(q.new_quantity)}` },
      { key: 'before', label: 'Previous total', num: true, cell: (q) => inr(q.previous_total) },
      { key: 'after', label: 'New total', num: true, cell: (q) => inr(q.new_total) },
      { key: 'reason', label: 'Reason', cell: (q) => (<>{q.reason}{q.exceeds_limit ? <small>Above what the batch allows</small> : null}</>) },
      { key: 'by', label: 'By', cell: (q) => q.changed_by_name },
    ]}
  />
);
