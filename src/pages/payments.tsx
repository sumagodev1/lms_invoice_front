import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type PageMeta } from '../api';
import { DownloadButton, UploadButton } from '../components/files';
import { FilterBar } from '../components/filters';
import { FormDialog, orNull, ReasonDialog, SelectField, TextField, useForm, type Form } from '../components/form';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Details, Modal, Notice, PageHead, Ready, useToast } from '../components/ui';
import { date, dateTime, fromPaise, inr, label, listed, paise, today } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { Payment, Settings, StoredDocument } from '../types';

/* What an invoice says about its payments. */
interface Payable {
  id: string;
  invoice_number: string;
  total_amount: string;
  received: string;
  outstanding: string;
}

const EMPTY = { amount: '', payment_date: '', payment_mode: '', transaction_reference: '', remarks: '', reason: '' };
const body = (v: typeof EMPTY) => ({
  amount: v.amount.trim() || undefined,
  payment_date: v.payment_date || undefined,
  payment_mode: v.payment_mode,
  transaction_reference: orNull(v.transaction_reference),
  remarks: orNull(v.remarks),
});
const check = (v: typeof EMPTY): Record<string, string> => {
  const wrong: Record<string, string> = {};
  const p = paise(v.amount);
  if (p === null) wrong.amount = 'Enter an amount like 12500 or 12500.50';
  else if (p <= 0n) wrong.amount = 'The amount must be more than 0';
  if (!v.payment_date) wrong.payment_date = 'Enter the date the payment was received';
  if (!v.payment_mode) wrong.payment_mode = 'Choose a payment mode';
  return wrong;
};

/* The fields of a payment, and what stays outstanding as the amount is typed (PRD §12.3, §12.4). */
function PaymentFields({ form, open }: { form: Form<typeof EMPTY>; open: string }) {
  const settings = useLoad<Settings>('/settings');
  const typed = paise(form.values.amount);
  const owed = paise(open);
  const left = typed !== null && owed !== null ? owed - typed : null;
  return (
    <>
      <div className="form-grid">
        <TextField form={form} name="amount" label="Amount received (₹)" required inputMode="decimal" maxLength={15} hint={<>Receivable: {inr(open)}. {owed !== null && owed > 0n && typed !== owed ? <button type="button" className="link-btn" onClick={() => form.set('amount', open)}>Received in full</button> : null}</>} />
        <TextField form={form} name="payment_date" label="Received on" type="date" required />
        <SelectField form={form} name="payment_mode" label="Payment mode" required empty="Choose" options={(settings.data?.payment_modes ?? []).map((value) => ({ value, label: label(value) }))} />
        <TextField form={form} name="transaction_reference" label="Transaction reference" maxLength={100} hint="UTR, cheque or transaction number." />
        <TextField form={form} name="remarks" label="Remarks" wide rows={2} maxLength={1000} />
      </div>
      {left !== null && typed! > 0n ? (
        <div style={{ marginTop: 14 }}>
          <Notice tone={left < 0n ? 'warn' : 'info'}>
            {left > 0n
              ? `Partial payment: ${inr(fromPaise(left))} stays outstanding.`
              : left === 0n
                ? 'Full payment: nothing stays outstanding.'
                : `${inr(fromPaise(-left))} more than what is outstanding.${settings.data && !settings.data.payment_allow_overpayment ? ' The settings do not allow this.' : ''}`}
          </Notice>
        </div>
      ) : null}
    </>
  );
}

export function AddPayment({ invoice, onClose, onDone }: { invoice: Payable; onClose: () => void; onDone: (message: string) => void }) {
  const form = useForm({ ...EMPTY, payment_date: today() });
  return (
    <FormDialog title={`Add payment for ${invoice.invoice_number}`} form={form} saveLabel="Save payment" onClose={onClose} check={check} save={async () => onDone((await api.post(`/invoices/${invoice.id}/payments`, body(form.values))).message)}>
      <p className="dialog-text">
        Invoice total {inr(invoice.total_amount)}, received so far {inr(invoice.received)}.
      </p>
      <PaymentFields form={form} open={invoice.outstanding} />
    </FormDialog>
  );
}

/* Edits a payment (PRD §12.6): the server reverses it and records the corrected one in its place. */
function CorrectPayment({ p, onClose, onDone }: { p: Payment; onClose: () => void; onDone: (message: string) => void }) {
  const form = useForm({ ...EMPTY, amount: p.amount, payment_date: p.payment_date, payment_mode: p.payment_mode, transaction_reference: p.transaction_reference ?? '', remarks: p.remarks ?? '' });
  /* What was open before this payment, as it is reversed first. */
  const invoice = useLoad<{ invoice: { outstanding: string } }>(`/invoices/${p.invoice_id}/payments`);
  const now = paise((invoice.data?.invoice.outstanding ?? '').replace(/^-/, ''));
  const open = now === null ? p.previous_outstanding : fromPaise((invoice.data!.invoice.outstanding.startsWith('-') ? -now : now) + paise(p.amount)!);
  return (
    <FormDialog
      title={`Edit payment ${p.transaction_number}`}
      form={form}
      saveLabel="Save correction"
      onClose={onClose}
      check={(v) => ({ ...check(v), ...(v.reason.trim().length < 3 ? { reason: 'Reason is required (at least 3 characters)' } : {}) })}
      save={async () => onDone((await api.post(`/payments/${p.id}/correct`, { ...body(form.values), reason: form.values.reason })).message)}
    >
      <p className="dialog-text">The payment is reversed and the corrected one is recorded in its place. Both stay in the history.</p>
      <PaymentFields form={form} open={open} />
      <div style={{ marginTop: 14 }}>
        <TextField form={form} name="reason" label="Reason for the correction" required rows={2} maxLength={1000} />
      </div>
    </FormDialog>
  );
}

/* ── Payments as a list, with what can be done on each ─────────────────────────────────────────────────────────────── */
type Dialog = { is: 'correct' | 'reverse' | 'open'; p: Payment };
/* `readOnly`: on the management dashboard, which changes nothing (PRD §14). */
export function PaymentTable({ rows, onChanged, short, readOnly, empty = 'No payment yet.' }: { rows: Payment[]; onChanged: () => void; short?: boolean; readOnly?: boolean; empty?: string }) {
  const can = useCan();
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const done = (message: string) => {
    toast(message);
    onChanged();
  };
  const invoice: Column<Payment>[] = [
    { key: 'invoice', label: 'Invoice', cell: (p) => (<>{can('invoices.view') ? <Link to={`/invoices/${p.invoice_id}`}>{p.invoice_number}</Link> : p.invoice_number}<small>{inr(p.invoice_amount)}</small></>) },
    { key: 'batch', label: 'Batch and milestone', cell: (p) => (<>{p.batch_name}, {p.milestone_code}<small>{listed(p.course_name, p.centre_name)}</small></>) },
  ];
  return (
    <>
      <Table
        caption="Payments"
        pin
        rows={rows}
        rowKey={(p) => p.id}
        dim={(p) => p.status !== 'ACTIVE'}
        empty={empty}
        columns={[
          {
            key: 'number',
            label: 'Payment',
            cell: (p) => (
              <>
                {can('payments.view') && !readOnly ? (
                  <button type="button" className="link-btn" onClick={() => setDialog({ is: 'open', p })}>
                    {p.transaction_number}
                  </button>
                ) : (
                  p.transaction_number
                )}
                <small>{date(p.payment_date)}</small>
              </>
            ),
          },
          ...(short ? [] : invoice),
          { key: 'amount', label: 'Amount', num: true, cell: (p) => (p.entry_type === 'REVERSAL' ? `−${inr(p.amount)}` : inr(p.amount)) },
          { key: 'mode', label: 'Mode and reference', cell: (p) => (<>{label(p.payment_mode)}<small>{p.transaction_reference}</small></>) },
          { key: 'after', label: 'Outstanding after', num: true, cell: (p) => (<>{inr(p.new_outstanding)}<small>before {inr(p.previous_outstanding)}</small></>) },
          { key: 'by', label: 'Recorded by', cell: (p) => (<>{p.added_by_name}<small>{dateTime(p.added_at)}</small></>) },
          { key: 'status', label: 'Status', cell: (p) => <PaymentStatus p={p} /> },
          ...(can('payments.edit') && !readOnly
            ? [
                {
                  key: 'act',
                  label: 'Actions',
                  cell: (p: Payment) =>
                    p.status === 'ACTIVE' ? (
                      <div className="row-actions" style={{ flexWrap: 'nowrap' }}>
                        <button type="button" className="btn ghost sm" onClick={() => setDialog({ is: 'correct', p })}>
                          Edit
                        </button>
                        <button type="button" className="btn danger sm" onClick={() => setDialog({ is: 'reverse', p })}>
                          Reverse
                        </button>
                      </div>
                    ) : (
                      '–'
                    ),
                },
              ]
            : []),
        ]}
      />
      {dialog?.is === 'correct' ? <CorrectPayment p={dialog.p} onClose={close} onDone={done} /> : null}
      {dialog?.is === 'open' ? <PaymentDialog id={dialog.p.id} number={dialog.p.transaction_number} onClose={close} onChanged={onChanged} /> : null}
      {dialog?.is === 'reverse' ? (
        <ReasonDialog
          title={`Reverse payment ${dialog.p.transaction_number}`}
          text={`${inr(dialog.p.amount)} becomes outstanding again on ${dialog.p.invoice_number}. The payment stays in the history next to its reversal.`}
          saveLabel="Reverse payment"
          danger
          onClose={close}
          save={async (reason) => done((await api.post(`/payments/${dialog.p.id}/reverse`, { reason })).message)}
        />
      ) : null}
    </>
  );
}

function PaymentStatus({ p }: { p: Payment }) {
  return (
    <>
      <Badge status={p.status}>{p.status === 'ACTIVE' ? 'Received' : undefined}</Badge>
      {p.entry_type === 'REVERSAL' ? <small>of {p.reverses_transaction_number}</small> : null}
      {p.reversed_by_transaction_number ? <small>by {p.reversed_by_transaction_number}</small> : null}
      {p.replaced_by_transaction_number ? <small>corrected in {p.replaced_by_transaction_number}</small> : null}
      {p.replaces_transaction_number ? <small>corrects {p.replaces_transaction_number}</small> : null}
    </>
  );
}

/* One payment with its supporting documents. */
function PaymentDialog({ id, number, onClose, onChanged }: { id: string; number: string; onClose: () => void; onChanged: () => void }) {
  const can = useCan();
  const toast = useToast();
  const payment = useLoad<Payment>(`/payments/${id}`);
  const [remove, setRemove] = useState<StoredDocument | null>(null);
  const reload = () => {
    payment.reload();
    onChanged();
  };
  return (
    <Modal title={`Payment ${number}`} onClose={onClose} size="wide">
      <Ready of={payment}>
        {(p) => (
          <>
            <Details
              items={[
                ['Invoice', p.invoice_number],
                ['Amount', p.entry_type === 'REVERSAL' ? `−${inr(p.amount)}` : inr(p.amount)],
                ['Received on', date(p.payment_date)],
                ['Mode', label(p.payment_mode)],
                ['Reference', p.transaction_reference],
                ['Outstanding', `${inr(p.previous_outstanding)} → ${inr(p.new_outstanding)}`],
                ['Recorded', `${dateTime(p.added_at)} by ${p.added_by_name}`],
                ['Status', <PaymentStatus key="s" p={p} />],
                p.remarks ? ['Remarks', p.remarks] : null,
                p.reason ? ['Reason', p.reason] : null,
                p.reversal_reason ? ['Reason of the reversal', p.reversal_reason] : null,
              ]}
            />
            <h3 style={{ margin: '18px 0 8px' }}>Supporting documents</h3>
            {p.documents.length ? (
              <ul className="blockers">
                {p.documents.map((d) => (
                  <li key={d.id}>
                    {d.file_name}{' '}
                    <DownloadButton path={`/payment-documents/${d.id}/download`} className="link-btn">
                      Download
                    </DownloadButton>{' '}
                    {can('payments.edit') ? (
                      <button type="button" className="link-btn" onClick={() => setRemove(d)}>
                        Remove
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">None yet.</p>
            )}
            {can('payments.add') && p.entry_type === 'PAYMENT' ? (
              <p style={{ marginTop: 10 }}>
                <UploadButton path={`/payments/${p.id}/documents`} done="Document added" onDone={reload}>
                  Add document
                </UploadButton>
              </p>
            ) : null}
          </>
        )}
      </Ready>
      {remove ? (
        <ReasonDialog
          title={`Remove ${remove.file_name}`}
          saveLabel="Remove document"
          danger
          onClose={() => setRemove(null)}
          save={async (reason) => {
            toast((await api.del(`/payment-documents/${remove.id}`, { reason })).message);
            reload();
          }}
        />
      ) : null}
    </Modal>
  );
}

/* ── Payment transaction history (PRD §12.5) ───────────────────────────────────────────────────────────────────────── */
export function PaymentList() {
  const filters = useFilters(['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'milestone_code', 'payment_mode', 'status']);
  const list = useLoad<Payment[], PageMeta & { totals: { received: string } }>('/payments', { ...filters.values, page: filters.page });
  const settings = useLoad<Settings>('/settings');
  return (
    <>
      <PageHead title="Payments" sub="Every payment received and every reversal, newest first." />
      <FilterBar
        filters={filters}
        show={['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'milestone_code']}
        searchLabel="Search payment, invoice or reference"
        dateLabel="Received"
        extra={[
          { key: 'payment_mode', label: 'Mode', all: 'All modes', options: (settings.data?.payment_modes ?? []).map((value) => ({ value, label: label(value) })) },
          { key: 'status', label: 'Status', all: 'All', options: [{ value: 'ACTIVE', label: 'Received' }, { value: 'REVERSED', label: 'Reversed' }, { value: 'REVERSAL', label: 'Reversals' }] },
        ]}
      />
      <Ready of={list}>
        {(rows, meta) => (
          <>
            {meta?.totals ? (
              <p className="dialog-text">
                Received in this list: <b>{inr(meta.totals.received)}</b>, after reversals.
              </p>
            ) : null}
            <PaymentTable rows={rows} onChanged={list.reload} empty={filters.active ? 'No payment matches these filters.' : 'No payment has been recorded yet.'} />
            <Pager meta={meta} onPage={filters.setPage} />
          </>
        )}
      </Ready>
    </>
  );
}
