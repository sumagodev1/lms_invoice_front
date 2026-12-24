import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { label, pct, today } from '../format';
import type { AnnexureType, MilestoneConfig } from '../types';
import { FormDialog, orNull, SelectField, TextField, useForm } from './form';
import { useToast } from './ui';

/* What a date method counts, as the label of its value. A method that is not here has no value. */
export const DATE_VALUE: Record<string, string> = {
  PERCENT_OF_DURATION: 'Percentage of the duration',
  DAYS_FROM_START: 'Days after the start date',
  DAYS_FROM_END: 'Days after the end date',
  DAYS_AFTER_PREVIOUS: 'Days after the invoice before it',
};
export const DATE_METHODS = ['START_DATE', 'DAYS_FROM_START', 'DAYS_AFTER_PREVIOUS', 'PERCENT_OF_DURATION', 'END_DATE', 'DAYS_FROM_END', 'FIXED_DATE'];
/* The first day of a batch is day 1, so 14 days after it is the 15th day. */
export const dayHint = (method: string, value: string): string | undefined =>
  method !== 'DAYS_FROM_START' ? undefined : /^\d{1,4}$/.test(value.trim()) ? `That is day ${Number(value) + 1} of the course.` : 'The start date is day 1, so 14 gives the 15th day.';
const num = (v: string | null) => (v ?? '').replace(/\.0+$/, '');

/* ── A new Annexure ────────────────────────────────────────────────────────────────────────────────────────────────── */
export function NewAnnexure({ others, onClose }: { others: AnnexureType[]; onClose: () => void }) {
  const go = useNavigate();
  const toast = useToast();
  const form = useForm({ name: `Annexure ${others.length + 1}` });
  return (
    <FormDialog
      title="New Annexure"
      form={form}
      saveLabel="Add Annexure"
      onClose={onClose}
      save={async () => {
        const r = await api.post<AnnexureType>('/annexure-types', { name: form.values.name });
        toast(`${r.message}. Set its payment terms next.`);
        go(`/config/annexures/${r.data.id}`);
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="name" label="Name" required wide maxLength={80} />
      </div>
    </FormDialog>
  );
}

/* ── When each invoice is due ──────────────────────────────────────────────────────────────────────────────────────── */
const ORDINAL = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

export function ScheduleDialog({ s, onClose, onDone }: { s: MilestoneConfig; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const items = [...s.items].sort((a, b) => a.sequence - b.sequence);
  const form = useForm<Record<string, string>>({
    effective_from: s.effective_from > today() ? s.effective_from : today(),
    ...Object.fromEntries(items.flatMap((i) => [[`m${i.sequence}`, i.date_method], [`v${i.sequence}`, num(i.date_value)], [`f${i.sequence}`, i.fixed_date ?? '']])),
  });
  const v = form.values;
  return (
    <FormDialog
      title={`Invoice schedule of ${s.annexure_name}`}
      form={form}
      size="wide"
      saveLabel="Save schedule"
      onClose={onClose}
      save={async () => {
        try {
          const r = await api.post(`/milestone-configs/${s.id}/schedule`, {
            effective_from: v.effective_from || undefined,
            items: items.map(({ sequence: n }) => ({ sequence: n, date_method: v[`m${n}`], date_value: DATE_VALUE[v[`m${n}`]!] ? orNull(v[`v${n}`]!) : null, fixed_date: v[`m${n}`] === 'FIXED_DATE' ? v[`f${n}`] || null : null })),
          });
          toast(r.message);
          onDone();
        } catch (e) {
          /* items.1.date_value → the field of the second invoice. */
          const err = e as { fields?: () => Record<string, string> };
          const wrong = err.fields?.();
          if (wrong)
            err.fields = () =>
              Object.fromEntries(
                Object.entries(wrong).map(([k, m]) => {
                  const at = /^items\.(\d+)\.(date_method|date_value|fixed_date)$/.exec(k);
                  const n = at && items[Number(at[1])]?.sequence;
                  return [n ? `${{ date_method: 'm', date_value: 'v', fixed_date: 'f' }[at[2]!]}${n}` : k, m];
                }),
              );
          throw e;
        }
      }}
    >
      <div className="dialog-text">
        <p>Say when each invoice is due. An invoice can be counted from the batch, or from the invoice before it, so a late first invoice also moves the second. One counted from the end date waits until the batch has ended in the system it comes from, and then uses the real end date.</p>
      </div>
      {items.map((i, n) => {
        const method = v[`m${i.sequence}`]!;
        const value = `v${i.sequence}`;
        return (
          <section key={i.sequence} className="item-card" aria-label={`${ORDINAL[n] ?? n + 1} invoice`}>
            <header>
              <b>
                {ORDINAL[n] ?? `${n + 1}.`} invoice: {i.name}
              </b>
              <span className="muted">{pct(i.percentage)}</span>
            </header>
            <div className="form-grid">
              <SelectField form={form} name={`m${i.sequence}`} label="When" required options={DATE_METHODS.filter((m) => n > 0 || m !== 'DAYS_AFTER_PREVIOUS').map((m) => ({ value: m, label: label(m) }))} />
              {DATE_VALUE[method] ? <TextField form={form} name={value} label={DATE_VALUE[method]!} required inputMode="decimal" hint={dayHint(method, v[value]!)} /> : null}
              {method === 'FIXED_DATE' ? <TextField form={form} name={`f${i.sequence}`} label="Fixed date" type="date" required /> : null}
            </div>
          </section>
        );
      })}
      <div className="form-grid">
        <TextField form={form} name="effective_from" label="For batches that start from" type="date" required hint="Batches already running keep the schedule they started with, unless their terms are revised on the page of the batch." />
      </div>
    </FormDialog>
  );
}
