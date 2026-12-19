import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { label, pct, today } from '../format';
import { useAction } from '../hooks';
import type { AnnexureType, MilestoneConfig } from '../types';
import { CheckField, ConfirmDialog, FormBox, FormDialog, orNull, SelectField, TextField, useForm, whole } from './form';
import { Card, Notice, OnOff, useToast } from './ui';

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
  const form = useForm({ name: `Annexure ${others.length + 1}`, description: '', copy_from: '' });
  const v = form.values;
  return (
    <FormDialog
      title="New Annexure"
      form={form}
      saveLabel="Add Annexure"
      onClose={onClose}
      save={async () => {
        const r = await api.post<AnnexureType>('/annexure-types', { name: v.name, description: orNull(v.description), copy_from: v.copy_from || undefined });
        toast(`${r.message}. Set its payment terms next.`);
        go(`/config/annexures/${r.data.id}`);
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="name" label="Name" required maxLength={80} />
        <SelectField form={form} name="copy_from" label="Start from" empty="Nothing, I set everything myself" options={others.map((a) => ({ value: a.id, label: `A copy of ${a.name}` }))} hint="A copy takes the rules, the wording and the payment terms, as a draft you can change." />
        <TextField form={form} name="description" label="Description" wide rows={2} maxLength={1000} />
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

/* ── Automatic invoices, the mail IDs they go to, and reminders ────────────────────────────────────────────────────── */
const autoValues = (a: AnnexureType) => ({ auto_invoice: a.auto_invoice, invoice_mail_to: a.invoice_mail_to.join(', '), reminder_days: String(a.reminder_days ?? '') });
const addresses = (text: string) => text.split(/[\s,;]+/).filter(Boolean);

export function Automation({ a, put, may, mailReady }: { a: AnnexureType; put: (a: AnnexureType) => void; may: boolean; mailReady: boolean }) {
  const toast = useToast();
  const [saved, setSaved] = useState(() => autoValues(a));
  const form = useForm(saved);
  const v = form.values;
  const { busy, error, run } = useAction();
  const [sure, setSure] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  const send = async () => {
    const r = await api.patch<AnnexureType>(`/annexure-types/${a.id}`, { auto_invoice: v.auto_invoice, invoice_mail_to: addresses(v.invoice_mail_to), reminder_days: whole(v.reminder_days) });
    form.setErrors({});
    setSaved(autoValues(r.data));
    form.patch(autoValues(r.data));
    put(r.data);
    toast(r.message);
  };
  const save = () =>
    run(async () => {
      try {
        await send();
      } catch (e) {
        const wrong = (e as { fields?: () => Record<string, string> }).fields?.() ?? {};
        form.setErrors(Object.fromEntries(Object.entries(wrong).map(([k, m]) => [k.startsWith('invoice_mail_to') ? 'invoice_mail_to' : k, m])));
        throw e;
      }
    });
  /* Switching it on issues what is ready at once: that is asked first. */
  const asks = v.auto_invoice && !saved.auto_invoice && a.ready_milestones > 0;
  const ready = `${a.ready_milestones} ${a.ready_milestones === 1 ? 'invoice is' : 'invoices are'}`;
  return (
    <Card title="Automatic invoices and reminders" sub="When on, the system issues each invoice on the day it is due and nothing is missing any more." actions={<OnOff on={a.auto_invoice} yes="Automatic" no="By hand" />}>
      {v.auto_invoice && !mailReady ? <Notice tone="warn">No mail server is set up on the server yet, so invoices are issued but their mails wait. The server settings needed are SMTP_HOST and SMTP_FROM.</Notice> : null}
      <FormBox
        onSubmit={async () => (asks ? setSure(true) : save())}
        error={error}
        shown={['auto_invoice', 'reminder_days', ...Object.keys(error?.fields() ?? {}).filter((k) => k.startsWith('invoice_mail_to'))]}
        actions={
          may ? (
            <button className="btn" disabled={busy || !dirty}>
              {busy ? 'Saving…' : dirty ? 'Save settings' : 'Settings saved'}
            </button>
          ) : null
        }
      >
        <div className="form-grid">
          <CheckField form={form} name="auto_invoice" label="Issue the invoices of this Annexure automatically" disabled={!may} hint="Each is issued within a minute once its day is reached and nothing else is needed; nobody checks it here first. One that was cancelled is never issued again by itself." />
          <TextField form={form} name="invoice_mail_to" label="Mail the invoices to" disabled={!may} maxLength={1500} placeholder="accounts@example.com, head@example.com" hint="One or more mail IDs, separated by commas. Automatic invoices go only to these, never to the client. Empty: no mail." />
          <TextField form={form} name="reminder_days" label="Remind this many days before" inputMode="numeric" disabled={!may} hint="In the notifications: before an invoice is due, when it is due, and when its payment is late. Empty: no reminders." />
        </div>
      </FormBox>
      {sure ? (
        <ConfirmDialog title="Issue invoices automatically?" yes="Switch on" onClose={() => setSure(false)} save={send}>
          <p>
            {ready} ready now and will be issued within a minute{addresses(v.invoice_mail_to).length ? ` and mailed to ${addresses(v.invoice_mail_to).join(', ')}` : ''}. An issued invoice keeps its number and can only be cancelled.
          </p>
        </ConfirmDialog>
      ) : null}
    </Card>
  );
}
