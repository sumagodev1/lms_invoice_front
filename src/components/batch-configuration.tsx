import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { batchText, date, dateTime, inr, label, listed, pct } from '../format';
import { useLoad } from '../hooks';
import { expected } from '../pages/annexures';
import { GST_RATE } from '../pages/financials';
import { useCan } from '../session';
import type { AnnexureRow, AnnexureType, Batch, FinancialConfig, MilestoneConfig, MilestoneItem } from '../types';
import { NO_ROW, RowField, rowName, useAnnexureRows } from './annexure-rows';
import { CheckField, FormDialog, SelectField, TextField, useForm } from './form';
import { Table } from './table';
import { Modal, Notice, Ready } from './ui';

/* What the invoicing of a batch follows, and changing it once it is configured (docs/OPEN_QUESTIONS.md, Q-58). */

type Fee = Pick<FinancialConfig, 'fee_per_student' | 'fee_includes_gst' | 'tax_treatment' | 'gst_rate' | 'pricing_method' | 'billing_units'> & { own_fee?: boolean };
const unit = (f: Pick<Fee, 'pricing_method' | 'billing_units'>) => (f.pricing_method === 'PER_CANDIDATE' ? 'per student' : `per student and ${f.pricing_method === 'PER_MONTH' ? 'month' : 'day'}, ${f.billing_units} ${f.pricing_method === 'PER_MONTH' ? 'months' : 'days'}`);
export const feeText = (f: Fee): string => `${inr(f.fee_per_student)} ${unit(f)}, ${f.tax_treatment === 'TAXABLE' ? `GST ${pct(f.gst_rate)} ${f.fee_includes_gst ? 'included' : 'extra'}` : 'no GST'}${f.own_fee ? ', for this batch only' : ''}`;

const TermsTable = ({ of, items }: { of: string; items: MilestoneItem[] }) => (
  <div style={{ marginTop: 14 }}>
    <Table
      caption={`Payment terms of ${of}`}
      rows={items}
      rowKey={(i) => String(i.sequence)}
      empty=""
      columns={[
        { key: 'name', label: 'Invoice', cell: (i): ReactNode => (<><b>{i.code}</b> {i.name}</>) },
        { key: 'share', label: 'Share', num: true, cell: (i) => pct(i.percentage) },
        { key: 'when', label: 'When', cell: expected },
      ]}
    />
  </div>
);

/* The payment terms a batch would get from an Annexure: those of its row in the table, else those chosen for the fee, else those of its course, its program, or of every course. */
export function Terms({ b, annexure, chosen, row }: { b: { start_date: string | null; course_id: string | null; program_id: string | null }; annexure: string; chosen?: string; row?: AnnexureRow | null }) {
  const can = useCan();
  const sets = useLoad<MilestoneConfig[]>(annexure && can('milestone_config.view', 'financial_config.view') ? '/milestone-configs' : null, { annexure_type_id: annexure, status: 'ACTIVE' });
  if (!annexure || !sets.data) return null;
  const on = b.start_date ?? '';
  const inForce = sets.data.filter((s) => s.effective_from <= on && (!s.effective_to || s.effective_to >= on));
  const set: Pick<MilestoneConfig, 'annexure_name' | 'items'> | undefined = row?.terms
    ? { annexure_name: `Sr. No. ${row.sr_no}`, items: row.terms.items }
    : chosen
    ? inForce.find((s) => s.id === chosen)
    : inForce.find((s) => s.course_id && s.course_id === b.course_id) ?? inForce.find((s) => !s.course_id && s.program_id && s.program_id === b.program_id) ?? inForce.find((s) => !s.course_id && !s.program_id);
  if (!set)
    return (
      <Notice tone="warn">
        {chosen ? 'The chosen milestone configuration is not' : 'This Annexure has no payment terms'} in force on {date(b.start_date)}, the start date of the batch. <Link to={`/config/annexures/${annexure}`}>Let them apply from that day or earlier</Link>, then come back.
      </Notice>
    );
  return <TermsTable of={set.annexure_name} items={set.items} />;
}

const INVOICED = ['GENERATED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'];
export const issuedOf = (b: Batch) => b.milestones.filter((m) => INVOICED.includes(m.status)).map((m) => m.code);
/* Whether the user may take another Annexure although there are invoices: they are cancelled with it (Q-58), which a payment prevents. */
const paidOf = (b: Batch) => b.invoices.filter((i) => i.has_payment).map((i) => i.invoice_number);

/*
 * Asked for on a batch that is configured: first says so, and what a change does and does not reach; the form opens only for who
 * goes on.
 */
export function ChangeConfiguration({ id, onClose, done }: { id: string; onClose: () => void; done: (message: string) => void }) {
  const can = useCan();
  const batch = useLoad<Batch>(`/batches/${id}`);
  const b = batch.data;
  const fees = useLoad<FinancialConfig[]>(b?.course_id && can('financial_config.view') ? '/financial-configs' : null, { course_id: b?.course_id, status: 'ACTIVE' });
  const [sure, setSure] = useState(false);
  if (sure && b?.snapshot && !fees.loading) return <ChangeForm b={b} fees={fees.data ?? []} onClose={onClose} done={done} />;
  return (
    <Modal title="The invoice for this batch is already configured" onClose={onClose} alert>
      <Ready of={batch}>
        {(x) => {
          if (!x.snapshot) return <p className="dialog-text">The invoice for this batch is not configured yet.</p>;
          const issued = issuedOf(x);
          const open = x.milestones.filter((m) => !issued.includes(m.code) && !m.not_eligible).map((m) => m.code);
          const swap = issued.length > 0 && can('invoices.cancel');
          const nothing = issued.length > 0 && !open.length && !swap;
          const correct = swap && can('invoices.generate') && !paidOf(x).length;
          const po = (x.purchase_orders ?? []).filter((p) => p.status === 'ISSUED').map((p) => p.po_number);
          return (
            <>
              <div className="dialog-text">
                <p>
                  {batchText(x)} follows <b>{listed(x.annexure_name, x.snapshot.terms.annexure_row && rowName(x.snapshot.terms.annexure_row))}</b> with a fee of <b>{feeText(x.snapshot.terms.financial)}</b>, since {dateTime(x.snapshot.created_at)}. It is read only, so that nothing changes by accident.
                </p>
                <p>
                  {!issued.length
                    ? 'No invoice has been issued yet, so a change applies to all of them.'
                    : open.length
                      ? `${issued.join(', ')} ${issued.length > 1 ? 'are' : 'is'} invoiced and ${issued.length > 1 ? 'stay' : 'stays'} as issued. A change of the fee applies only to ${open.join(', ')}.`
                      : swap
                        ? 'All its invoices have been issued, so a new fee needs them to be issued again.'
                        : 'All its invoices have been issued, so nothing is left to change.'}
                </p>
                {correct ? <p>An issued invoice keeps its amount, unless you choose in the form to issue it again.</p> : null}
                {!swap ? null : paidOf(x).length ? (
                  <p>A payment is recorded on {paidOf(x).join(', ')}: the Annexure can change, and the invoice be corrected, only after it is reversed.</p>
                ) : (
                  <p>Another Annexure cancels {x.invoices.map((i) => i.invoice_number).join(', ')}; new invoices are then generated by the new one.</p>
                )}
                {po.length && !nothing ? <p>{`Purchase order ${po.join(', ')} was made on the present terms. If the amounts change, cancel it and generate a new one.`}</p> : null}
              </div>
              <div className="actions">
                <button type="button" className="btn ghost" onClick={onClose} data-autofocus>
                  {nothing ? 'Close' : 'Keep it as it is'}
                </button>
                {nothing ? null : (
                  <button type="button" className="btn" onClick={() => setSure(true)}>
                    Change it anyway
                  </button>
                )}
              </div>
            </>
          );
        }}
      </Ready>
    </Modal>
  );
}

/* 20000, 20000.0 and 20000.00 are the same amount. */
const plain = (v: string) => (v.includes('.') ? v.trim().replace(/0+$/, '').replace(/\.$/, '') : v.trim());
const NO_FEE = { fee_per_student: '', pricing_method: 'PER_CANDIDATE', billing_units: '', gst: 'TAXABLE', gst_rate: GST_RATE, fee_includes_gst: false };
type FeeOf = Pick<Fee, 'fee_per_student' | 'pricing_method' | 'billing_units' | 'fee_includes_gst' | 'tax_treatment' | 'gst_rate'>;
const feeValues = (f: FeeOf | undefined) =>
  f ? { fee_per_student: f.fee_per_student, pricing_method: f.pricing_method as string, billing_units: f.billing_units ?? '', gst: f.tax_treatment as string, gst_rate: f.tax_treatment === 'TAXABLE' ? f.gst_rate : GST_RATE, fee_includes_gst: f.fee_includes_gst } : NO_FEE;

function ChangeForm({ b, fees, onClose, done }: { b: Batch; fees: FinancialConfig[]; onClose: () => void; done: (message: string) => void }) {
  const can = useCan();
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  /* The fee of the course under an Annexure on the day the batch starts. */
  const start = b.start_date ?? '';
  const inForce = (annexure: string) => fees.find((f) => f.annexure_type_id === annexure && f.effective_from <= start && (!f.effective_to || f.effective_to >= start));
  /* A batch with a fee of its own starts from that one under its present Annexure; every other from the fee of its course. */
  const was = b.snapshot!.terms.financial;
  const ownOf = (annexure: string) => (was.own_fee && annexure === b.annexure_type_id ? was : undefined);
  const startsFrom = (annexure: string) => ownOf(annexure) ?? inForce(annexure);
  /* The row of an Annexure: under the present one that of the batch, under another it is chosen anew. */
  const rowOf = (annexure: string) => (annexure === b.annexure_type_id ? (b.annexure_row_id ?? NO_ROW) : '');
  const form = useForm({ annexure_type_id: b.annexure_type_id, annexure_row_id: rowOf(b.annexure_type_id), newest: false, reissue: false, reason: '', engagement_order: b.engagement_order ?? '', ...feeValues(startsFrom(b.annexure_type_id)) });
  const v = form.values;
  const rows = useAnnexureRows(v.annexure_type_id, v.annexure_row_id);
  const taxable = v.gst === 'TAXABLE';
  const issued = issuedOf(b);
  const mayFee = can('financial_config.configure');
  const mayOrder = can('batches.edit');
  /* None of its own yet: the client's, else the last one entered, is filled in. */
  const suggested = useLoad<{ order: string | null }>(mayOrder && !b.engagement_order ? '/batches/engagement-order' : null, b.client_id ? { client_id: b.client_id } : undefined).data?.order;
  useEffect(() => {
    if (suggested && !form.values.engagement_order.trim()) form.set('engagement_order', suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested]);
  const newOrder = mayOrder && v.engagement_order.trim() !== (b.engagement_order ?? '');
  const byUnit = v.pricing_method !== 'PER_CANDIDATE';
  const now = inForce(v.annexure_type_id);
  const own = ownOf(v.annexure_type_id);
  const isFee = (f: FeeOf | undefined) => {
    if (!f) return false;
    const is = feeValues(f);
    return plain(v.fee_per_student) === plain(is.fee_per_student) && v.pricing_method === is.pricing_method && (!byUnit || plain(v.billing_units) === plain(is.billing_units)) && v.gst === is.gst && (!taxable || (plain(v.gst_rate) === plain(is.gst_rate) && v.fee_includes_gst === is.fee_includes_gst));
  };
  /* Back to the fee of the course; or an amount that is neither the present one nor the course's: a fee of this batch alone. */
  const courseFee = Boolean(own) && !isFee(own) && isFee(now);
  const newFee = !isFee(own ?? now) && !courseFee;
  const take = (f: FeeOf | undefined) => {
    for (const [k, x] of Object.entries(feeValues(f))) form.set(k as keyof typeof NO_FEE, x as never);
  };
  const other = v.annexure_type_id !== b.annexure_type_id;
  /* Under the same Annexure and row it keeps the payment terms it has, unless the newest are ticked. */
  const keeps = !other && v.annexure_row_id === rowOf(b.annexure_type_id);
  const newer = keeps ? b.newest_terms : null;
  const paid = paidOf(b);
  const locked = issued.length > 0 && (paid.length > 0 || !can('invoices.cancel'));
  const cancels = other ? b.invoices : [];
  const numbers = b.invoices.map((i) => i.invoice_number).join(', ');
  /* Under the same Annexure: the issued invoices again, on the new terms, when the user asks for it. */
  const mayReissue = !other && issued.length > 0 && !locked && can('invoices.generate');
  const reissues = mayReissue && v.reissue;
  const name = annexures.data?.find((a) => a.id === v.annexure_type_id)?.name ?? b.annexure_name ?? 'this Annexure';
  const save = async () => {
    try {
      const r = await api.post(`/batches/${b.id}/revise-terms`, {
        reason: v.reason,
        ...(other ? { annexure_type_id: v.annexure_type_id } : {}),
        ...(rows.rows.length && v.annexure_row_id !== rowOf(v.annexure_type_id) ? { annexure_row_id: v.annexure_row_id === NO_ROW ? null : v.annexure_row_id } : {}),
        ...(cancels.length ? { cancel_invoices: cancels.map((i) => i.id) } : {}),
        ...(reissues ? { reissue_invoices: b.invoices.map((i) => i.id) } : {}),
        ...(newOrder ? { engagement_order: v.engagement_order.trim() } : {}),
        ...(newer && v.newest ? { newest_terms: true } : {}),
        ...(courseFee ? { course_fee: true } : {}),
        ...(newFee
          ? { fee: { fee_per_student: v.fee_per_student.trim(), pricing_method: v.pricing_method, billing_units: byUnit ? v.billing_units.trim() || null : null, tax_treatment: v.gst, gst_rate: taxable ? v.gst_rate.trim() : '0', fee_includes_gst: taxable && v.fee_includes_gst } }
          : {}),
      });
      done(r.message);
    } catch (e) {
      if (e instanceof ApiError) for (const d of e.details) d.field = d.field?.replace('body.fee.', 'body.');
      throw e;
    }
  };
  return (
    <FormDialog title={`Change the configuration of ${batchText(b)}`} form={form} size="wide" saveLabel={cancels.length ? `Cancel ${cancels.length > 1 ? 'invoices' : 'invoice'} and change` : reissues ? 'Change and issue again' : 'Change configuration'} onClose={onClose} save={save}
      /* Every invoice prints it: one that is there can be replaced, not emptied. */
      check={(x): Record<string, string> => ({
        ...(newOrder && !x.engagement_order.trim() ? { engagement_order: 'Enter the engagement order: it is printed on the invoices of this batch' } : {}),
        ...(rows.missing ? { [rows.rows.length ? 'annexure_row_id' : 'annexure_type_id']: rows.missing } : {}),
      })}
    >
      <div className="dialog-text">
        <p>
          Now: {listed(b.annexure_name, b.snapshot!.terms.annexure_row && rowName(b.snapshot!.terms.annexure_row))}, {feeText(was)}.{issued.length && !other && !reissues ? ` ${issued.join(', ')} ${issued.length > 1 ? 'stay' : 'stays'} as invoiced.` : ''} The terms of today stay in the history of the batch.
        </p>
        {mayOrder ? (
          <p>
            Its name, dates, client and client PO number: <Link to={`/batches/${b.id}/edit`}>Edit the batch</Link>.
          </p>
        ) : null}
      </div>
      <div className="form-grid">
        <SelectField
          form={form}
          name="annexure_type_id"
          label="Annexure"
          required
          disabled={locked}
          options={(annexures.data ?? [{ id: b.annexure_type_id, name: b.annexure_name ?? '', is_active: true }]).filter((a) => a.is_active || a.id === b.annexure_type_id).map((a) => ({ value: a.id, label: a.name }))}
          onPick={(a) => {
            form.set('annexure_row_id', rowOf(a));
            take(startsFrom(a));
          }}
          hint={
            !issued.length
              ? undefined
              : paid.length
                ? `A payment is recorded on ${paid.join(', ')}: reverse it first, then the Annexure can change.`
                : locked
                  ? 'An invoice of the batch is issued: only someone who may cancel invoices can change the Annexure.'
                  : `Another Annexure cancels ${numbers}.`
          }
        />
        <RowField form={form} of={rows} saved={keeps} />
      </div>
      {cancels.length ? (
        <div style={{ marginTop: 14 }}>
          <Notice tone="warn">
            {numbers} {cancels.length > 1 ? 'are' : 'is'} cancelled with the reason below and {cancels.length > 1 ? 'stay' : 'stays'} in the history. This cannot be undone. All invoices of the batch then follow {name}: generate them again in Course Invoicing.
          </Notice>
        </div>
      ) : null}
      {keeps ? <TermsTable of="this batch" items={newer && v.newest ? newer.milestones : b.snapshot!.terms.milestones} /> : <Terms b={b} annexure={v.annexure_type_id} row={rows.row} />}
      {newer ? (
        <div style={{ marginTop: 14 }}>
          <CheckField form={form} name="newest" label="Use the newest payment terms of the Annexure" />
          <p className="hint">{v.newest ? 'The batch moves to the newest payment terms, for the invoices not issued yet.' : 'The Annexure has newer payment terms. Not ticked: this batch keeps the ones it started with.'}</p>
        </div>
      ) : null}
      {!now && !own ? (
        <div style={{ marginTop: 14 }}>
          <Notice tone={mayFee ? 'info' : 'warn'}>
            {b.course_name} has no fee under {name} on {date(b.start_date)}, the start date of the batch. {mayFee ? 'Enter one here: it is for this batch only.' : 'Ask someone who may enter fees.'}
          </Notice>
        </div>
      ) : null}
      <div className="form-grid" style={{ marginTop: 14 }}>
        <TextField form={form} name="fee_per_student" label={`Course fee per student${byUnit ? (v.pricing_method === 'PER_MONTH' ? ' per month' : ' per day') : ''} (₹)`} required disabled={!mayFee} inputMode="decimal" maxLength={15} />
        <SelectField form={form} name="pricing_method" label="Pricing" required disabled={!mayFee} options={['PER_CANDIDATE', 'PER_MONTH', 'PER_DAY'].map((value) => ({ value, label: label(value) }))} />
        {byUnit ? <TextField form={form} name="billing_units" label={v.pricing_method === 'PER_MONTH' ? 'Months billed per student' : 'Days billed per student'} required disabled={!mayFee} inputMode="decimal" /> : null}
        <SelectField form={form} name="gst" label="GST treatment" required disabled={!mayFee} options={[{ value: 'TAXABLE', label: 'Taxable' }, { value: 'EXEMPT', label: 'Exempt' }, { value: 'NOT_APPLICABLE', label: 'Not applicable' }]} />
        {taxable ? <TextField form={form} name="gst_rate" label="GST percentage" required disabled={!mayFee} inputMode="decimal" maxLength={6} /> : null}
        {taxable ? <CheckField form={form} name="fee_includes_gst" label="The fee above includes GST" disabled={!mayFee} /> : null}
      </div>
      <div style={{ marginTop: 14 }}>
        {newFee && v.fee_per_student.trim() ? (
          <Notice tone="info">
            This fee is for this batch only. {now ? `The course fee of ${b.course_name} under ${name} stays ${feeText(now)}.` : 'No fee is saved for the course.'}
          </Notice>
        ) : null}
        {courseFee ? <Notice tone="info">The batch goes back to the fee of {b.course_name}.</Notice> : null}
        {own && now && !courseFee && !isFee(now) ? (
          <button type="button" className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => take(now)}>
            Use the course fee: {feeText(now)}
          </button>
        ) : null}
      </div>
      {mayReissue ? (
        <div style={{ marginTop: 14 }}>
          <CheckField form={form} name="reissue" label={`Also correct the issued ${b.invoices.length > 1 ? 'invoices' : 'invoice'}: ${numbers}`} />
          <div style={{ marginTop: 10 }}>
            <Notice tone={reissues ? 'warn' : 'info'}>
              {reissues
                ? `${numbers} ${b.invoices.length > 1 ? 'are' : 'is'} cancelled with the reason below and issued again at once on these terms, with a new number and the date of today. This cannot be undone; the cancelled ${b.invoices.length > 1 ? 'invoices stay' : 'invoice stays'} in the history.`
                : `Not ticked: ${numbers} ${b.invoices.length > 1 ? 'keep their amounts' : 'keeps its amount'}. Only the invoices not issued yet follow the change.`}
            </Notice>
          </div>
        </div>
      ) : null}
      <div className="form-grid" style={{ marginTop: 14 }}>
        <TextField
          form={form}
          name="engagement_order"
          label="Engagement Order"
          wide
          maxLength={200}
          required={Boolean(b.engagement_order)}
          disabled={!mayOrder}
          hint={b.engagement_order ? 'Printed on the invoices of this batch not issued yet.' : `Printed on the invoices of this batch not issued yet.${suggested && v.engagement_order === suggested ? ' Filled in: change it if this batch has another order.' : ' Empty: the one of the client.'}`}
        />
        <TextField form={form} name="reason" label="Reason for the change" wide rows={2} required maxLength={1000} />
      </div>
    </FormDialog>
  );
}

/* In a row of the started courses: what a configured batch follows. */
export const configuredText = (c: Fee & { annexure_name: string; annexure_row?: { sr_no: string } | null; at: string; by: string | null; milestones: { code: string; invoiced: boolean }[] }) => ({
  terms: `${c.annexure_name}${c.annexure_row ? ` Sr. No. ${c.annexure_row.sr_no}` : ''}, ${feeText(c)}`,
  since: listed(`Since ${dateTime(c.at)} by ${c.by ?? 'the system'}`, c.milestones.some((m) => m.invoiced) && `${c.milestones.filter((m) => m.invoiced).map((m) => m.code).join(', ')} invoiced`),
});
