import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { date, dateTime, inr, listed, pct } from '../format';
import { useAction, useLoad } from '../hooks';
import { expected } from '../pages/annexures';
import { GST_RATE } from '../pages/financials';
import { useCan } from '../session';
import type { AnnexureType, Batch, FinancialConfig, MilestoneConfig } from '../types';
import { CheckField, FormDialog, SelectField, TextField, useForm } from './form';
import { Table } from './table';
import { Failure, Modal, Notice, Ready, useToast } from './ui';

/* What the invoicing of a batch follows, and changing it once it is configured (docs/OPEN_QUESTIONS.md, Q-58). */

type Fee = Pick<FinancialConfig, 'fee_per_student' | 'fee_includes_gst' | 'tax_treatment' | 'gst_rate' | 'pricing_method' | 'billing_units'> & { own_fee?: boolean };
const unit = (f: Pick<Fee, 'pricing_method' | 'billing_units'>) => (f.pricing_method === 'PER_CANDIDATE' ? 'per student' : `per student and ${f.pricing_method === 'PER_MONTH' ? 'month' : 'day'}, ${f.billing_units} ${f.pricing_method === 'PER_MONTH' ? 'months' : 'days'}`);
export const feeText = (f: Fee): string => `${inr(f.fee_per_student)} ${unit(f)}, ${f.tax_treatment === 'TAXABLE' ? `GST ${pct(f.gst_rate)} ${f.fee_includes_gst ? 'included' : 'extra'}` : 'no GST'}${f.own_fee ? ', for this batch only' : ''}`;

/*
 * The payment terms a batch would get from an Annexure: those chosen for the fee, else those of its course, its program, or of every
 * course. When they start only after the batch, whoever may change them lets them apply from its start date here. `found` hears
 * whether there are any (null: not known).
 */
export function Terms({ b, annexure, chosen, found, applied }: {
  b: { start_date: string | null; course_id: string | null; program_id: string | null };
  annexure: string;
  chosen?: string;
  found?: (yes: boolean | null) => void;
  applied?: (message: string) => void;
}) {
  const can = useCan();
  const toast = useToast();
  const action = useAction();
  const sets = useLoad<MilestoneConfig[]>(annexure && can('milestone_config.view', 'financial_config.view') ? '/milestone-configs' : null, { annexure_type_id: annexure, status: 'ACTIVE' });
  const on = b.start_date ?? '';
  const pick = (list: MilestoneConfig[]) =>
    list.find((s) => s.course_id && s.course_id === b.course_id) ?? list.find((s) => !s.course_id && s.program_id && s.program_id === b.program_id) ?? list.find((s) => !s.course_id && !s.program_id);
  const inForce = (sets.data ?? []).filter((s) => s.effective_from <= on && (!s.effective_to || s.effective_to >= on));
  const set = chosen ? inForce.find((s) => s.id === chosen) : pick(inForce);
  const known = annexure && sets.data && on ? Boolean(set) : null;
  useEffect(() => found?.(known), [found, known]);
  if (!annexure || !sets.data) return null;
  if (!set) {
    /* The latest that start after the batch: the same milestones, only from an earlier day. */
    const later = !chosen && on && can('milestone_config.activate') && can('milestone_config.configure') ? pick(sets.data.filter((s) => s.effective_from > on).sort((x, y) => y.version - x.version)) : undefined;
    const apply = (s: MilestoneConfig) =>
      action.run(async () => {
        const items = s.items.map(({ sequence, date_method, date_value, fixed_date }) => ({ sequence, date_method, date_value, fixed_date }));
        const { message } = await api.post(`/milestone-configs/${s.id}/schedule`, { effective_from: on, items });
        if (applied) applied(message);
        else {
          toast(message);
          sets.reload();
        }
      });
    if (later)
      return (
        <Notice tone="warn">
          <p style={{ marginTop: 0 }}>
            The payment terms of {later.annexure_name} apply only to batches that start from {date(later.effective_from)}. This batch started on {date(on)}, so no invoice can be made for it yet.
          </p>
          <Failure error={action.error} />
          <button type="button" className="btn sm" disabled={action.busy} onClick={() => void apply(later)}>
            {action.busy ? 'Please wait…' : `Let them apply from ${date(on)}`}
          </button>
          <p className="small" style={{ marginBottom: 0 }}>For every batch of this Annexure that starts from that day. Those already configured then start too; batches already running keep their terms.</p>
        </Notice>
      );
    return (
      <Notice tone="warn">
        {chosen ? 'The chosen milestone configuration is not' : 'This Annexure has no payment terms'} in force on {date(b.start_date)}, the start date of the batch. <Link to={`/config/annexures/${annexure}`}>Let them apply from that day or earlier</Link>, then come back.
      </Notice>
    );
  }
  return (
    <div style={{ marginTop: 14 }}>
      <Table
        caption={`Payment terms of ${set.annexure_name}`}
        rows={set.items}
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
}

const INVOICED = ['GENERATED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'];
const issuedOf = (b: Batch) => b.milestones.filter((m) => INVOICED.includes(m.status)).map((m) => m.code);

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
          const po = (x.purchase_orders ?? []).filter((p) => p.status === 'ISSUED').map((p) => p.po_number);
          return (
            <>
              <div className="dialog-text">
                <p>
                  {x.name} follows <b>{x.annexure_name}</b> with a fee of <b>{feeText(x.snapshot.terms.financial)}</b>, since {dateTime(x.snapshot.created_at)}. It is read only, so that nothing changes by accident.
                </p>
                <p>
                  {!issued.length
                    ? 'No invoice has been issued yet, so a change applies to all of them.'
                    : open.length
                      ? `${issued.join(', ')} ${issued.length > 1 ? 'are' : 'is'} invoiced and ${issued.length > 1 ? 'stay' : 'stays'} as issued. A change applies only to ${open.join(', ')}.`
                      : 'All its invoices have been issued, so nothing is left to change.'}
                </p>
                {po.length && (open.length || !issued.length) ? <p>{`Purchase order ${po.join(', ')} was made on the present terms. If the amounts change, cancel it and generate a new one.`}</p> : null}
              </div>
              <div className="actions">
                <button type="button" className="btn ghost" onClick={onClose} data-autofocus>
                  {issued.length && !open.length ? 'Close' : 'Keep it as it is'}
                </button>
                {issued.length && !open.length ? null : (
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
const NO_FEE = { fee_per_student: '', gst: 'TAXABLE', gst_rate: GST_RATE, fee_includes_gst: false };
type FeeOf = Pick<Fee, 'fee_per_student' | 'fee_includes_gst' | 'tax_treatment' | 'gst_rate'>;
const feeValues = (f: FeeOf | undefined) =>
  f ? { fee_per_student: f.fee_per_student, gst: f.tax_treatment as string, gst_rate: f.tax_treatment === 'TAXABLE' ? f.gst_rate : GST_RATE, fee_includes_gst: f.fee_includes_gst } : NO_FEE;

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
  const form = useForm({ annexure_type_id: b.annexure_type_id, reason: '', ...feeValues(startsFrom(b.annexure_type_id)) });
  const v = form.values;
  const taxable = v.gst === 'TAXABLE';
  const issued = issuedOf(b);
  const mayFee = can('financial_config.configure');
  const now = inForce(v.annexure_type_id);
  const own = ownOf(v.annexure_type_id);
  const isFee = (f: FeeOf | undefined) => {
    if (!f) return false;
    const is = feeValues(f);
    return plain(v.fee_per_student) === plain(is.fee_per_student) && v.gst === is.gst && (!taxable || (plain(v.gst_rate) === plain(is.gst_rate) && v.fee_includes_gst === is.fee_includes_gst));
  };
  /* Back to the fee of the course; or an amount that is neither the present one nor the course's: a fee of this batch alone. */
  const courseFee = Boolean(own) && !isFee(own) && isFee(now);
  const newFee = !isFee(own ?? now) && !courseFee;
  const take = (f: FeeOf | undefined) => {
    for (const [k, x] of Object.entries(feeValues(f))) form.set(k as keyof typeof NO_FEE, x as never);
  };
  const other = v.annexure_type_id !== b.annexure_type_id;
  const name = annexures.data?.find((a) => a.id === v.annexure_type_id)?.name ?? b.annexure_name ?? 'this Annexure';
  const save = async () => {
    try {
      const r = await api.post(`/batches/${b.id}/revise-terms`, {
        reason: v.reason,
        ...(other ? { annexure_type_id: v.annexure_type_id } : {}),
        ...(courseFee ? { course_fee: true } : {}),
        ...(newFee
          ? { fee: { fee_per_student: v.fee_per_student.trim(), tax_treatment: v.gst, gst_rate: taxable ? v.gst_rate.trim() : '0', fee_includes_gst: taxable && v.fee_includes_gst } }
          : {}),
      });
      done(r.message);
    } catch (e) {
      if (e instanceof ApiError) for (const d of e.details) d.field = d.field?.replace('body.fee.', 'body.');
      throw e;
    }
  };
  return (
    <FormDialog title={`Change the configuration of ${b.name}`} form={form} size="wide" saveLabel="Change configuration" onClose={onClose} save={save}>
      <div className="dialog-text">
        <p>
          Now: {b.annexure_name}, {feeText(was)}.{issued.length ? ` ${issued.join(', ')} ${issued.length > 1 ? 'stay' : 'stays'} as invoiced.` : ''} The terms of today stay in the history of the batch.
        </p>
      </div>
      <div className="form-grid">
        <SelectField
          form={form}
          name="annexure_type_id"
          label="Annexure"
          required
          disabled={issued.length > 0}
          options={(annexures.data ?? [{ id: b.annexure_type_id, name: b.annexure_name ?? '', is_active: true }]).filter((a) => a.is_active || a.id === b.annexure_type_id).map((a) => ({ value: a.id, label: a.name }))}
          onPick={(a) => take(startsFrom(a))}
          hint={issued.length ? 'Can change only while no invoice of the batch is issued.' : undefined}
        />
      </div>
      <Terms b={b} annexure={v.annexure_type_id} />
      {!now && !own ? (
        <div style={{ marginTop: 14 }}>
          <Notice tone={mayFee ? 'info' : 'warn'}>
            {b.course_name} has no fee under {name} on {date(b.start_date)}, the start date of the batch. {mayFee ? 'Enter one here: it is for this batch only.' : 'Ask someone who may enter fees.'}
          </Notice>
        </div>
      ) : null}
      <div className="form-grid" style={{ marginTop: 14 }}>
        <TextField form={form} name="fee_per_student" label="Course fee per student (₹)" required disabled={!mayFee} inputMode="decimal" maxLength={15} hint={(own ?? now) && (own ?? now)!.pricing_method !== 'PER_CANDIDATE' ? `Charged ${unit((own ?? now)!)}.` : undefined} />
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
      <div className="form-grid" style={{ marginTop: 14 }}>
        <TextField form={form} name="reason" label="Reason for the change" wide rows={2} required maxLength={1000} />
      </div>
    </FormDialog>
  );
}

/* In a row of the started courses: what a configured batch follows. */
export const configuredText = (c: Fee & { annexure_name: string; at: string; by: string | null; milestones: { code: string; invoiced: boolean }[] }) => ({
  terms: `${c.annexure_name}, ${feeText(c)}`,
  since: listed(`Since ${dateTime(c.at)} by ${c.by ?? 'the system'}`, c.milestones.some((m) => m.invoiced) && `${c.milestones.filter((m) => m.invoiced).map((m) => m.code).join(', ')} invoiced`),
});
