import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { count, date, dateTime, fromPaise, label, paise, pct } from '../format';
import { useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureRow, AnnexureRows, AnnexureType, MilestoneItem } from '../types';
import { DATE_METHODS, DATE_VALUE } from './annexure-forms';
import { UploadButton } from './files';
import { ConfirmDialog, FormDialog, orNull, SelectField, TextField, useForm, type Form } from './form';
import { Card, Details, Icon, Notice, Ready, useToast } from './ui';

/*
 * The table of an Annexure exactly as its Word file has it, with the payment terms of each row beside it (docs/OPEN_QUESTIONS.md,
 * Q-80). The file is the master: here the shares and their conditions are configured, and a rate can be corrected.
 */

/* ── The conditions a payment can have ─────────────────────────────────────────────────────────────────────────────── */
interface Line {
  key: number;
  percentage: string;
  condition: string;
  /* The share of the duration, the number of days or the placement needed. */
  value: string;
  /* A condition in the user's own words, and when it is due. */
  text: string;
  date_method: string;
  fixed_date: string;
}
interface Condition {
  label: string;
  type: string;
  method: string;
  /* What the number beside it means. */
  value?: string;
  /* How it reads, also on the invoice: "1st instalment (30%) on …". */
  name: (n: string) => string;
}
const CONDITIONS: Record<string, Condition> = {
  START: { label: 'At the commencement of the course', type: 'COMMENCEMENT', method: 'START_DATE', name: () => 'Commencement of the course' },
  MIDDLE: { label: 'At the middle of the course (50% of the duration)', type: 'MID_COURSE', method: 'PERCENT_OF_DURATION', name: () => 'Middle of the course' },
  PERCENT: { label: 'After a part of the course duration', type: 'CUSTOM', method: 'PERCENT_OF_DURATION', value: 'Part of the duration completed (%)', name: (n) => `Completion of ${n}% of the duration` },
  DAYS: { label: 'After a number of training days', type: 'CUSTOM', method: 'DAYS_FROM_START', value: 'Training days completed', name: (n) => `Completion of ${n} training days` },
  END: { label: 'At the end of the batch', type: 'COMPLETION', method: 'END_DATE', name: () => 'Completion of the batch' },
  ASSESSMENT: { label: 'On the assessment', type: 'ASSESSMENT', method: 'END_DATE', name: () => 'Assessment' },
  CERTIFICATION: { label: 'On completion and certification', type: 'COMPLETION_CERTIFICATION', method: 'END_DATE', name: () => 'Completion and certification' },
  PLACEMENT: { label: 'On placement of the students', type: 'PLACEMENT', method: 'END_DATE', value: 'Placement needed (%)', name: () => 'Placement' },
  PREVIOUS: { label: 'A number of days after the payment before it', type: 'CUSTOM', method: 'DAYS_AFTER_PREVIOUS', value: 'Days after the payment before it', name: (n) => `Completion of ${n} days after the previous instalment` },
  OTHER: { label: 'On another milestone or condition', type: 'CUSTOM', method: '', name: () => '' },
};
const num = (v: string | null | undefined) => (v ?? '').trim().replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

let nextKey = 1;
const empty = (): Line => ({ key: nextKey++, percentage: '', condition: '', value: '', text: '', date_method: '', fixed_date: '' });
const toLine = (i: MilestoneItem): Line => {
  const value = num(i.eligibility_type === 'PLACEMENT' ? i.placement_threshold : i.date_value);
  const known = Object.entries(CONDITIONS).find(([, c]) => c.type === i.eligibility_type && c.method === i.date_method && c.name(value) === i.name);
  return { ...empty(), percentage: num(i.percentage), condition: known?.[0] ?? 'OTHER', value, text: known ? '' : i.name, date_method: known ? '' : i.date_method, fixed_date: i.fixed_date ?? '' };
};
const toItem = (l: Line, n: number) => {
  const c = CONDITIONS[l.condition]!;
  const method = c.method || l.date_method;
  const name = l.condition === 'OTHER' ? l.text.trim() : c.name(num(l.value));
  return {
    sequence: n + 1, code: `M${n + 1}`, name, percentage: l.percentage.trim(), eligibility_type: c.type, eligibility_condition: name, date_method: method,
    date_value: l.condition === 'MIDDLE' ? '50' : DATE_VALUE[method] ? orNull(l.value) : null,
    fixed_date: method === 'FIXED_DATE' ? l.fixed_date || null : null,
    placement_threshold: l.condition === 'PLACEMENT' ? orNull(l.value) : null,
  };
};
/* What is missing, by the field it is missing in. */
function mistakes(items: Line[]): Record<string, string> {
  const out: Record<string, string> = {};
  const number = (v: string) => /^\d{1,4}(\.\d{1,2})?$/.test(v.trim()) && Number(v) > 0;
  items.forEach((l, n) => {
    const at = (k: keyof Line, m: string) => (out[`${n}.${k}`] = m);
    if (!number(l.percentage) || Number(l.percentage) > 100) at('percentage', 'Enter a share between 0 and 100');
    if (!l.condition) at('condition', 'Choose the condition');
    const method = l.condition === 'OTHER' ? l.date_method : CONDITIONS[l.condition]?.method;
    if (l.condition === 'OTHER' && l.text.trim().length < 3) at('text', 'Describe the condition');
    if (l.condition === 'OTHER' && !method) at('date_method', 'Choose when it is due');
    if (method === 'FIXED_DATE' && !l.fixed_date) at('fixed_date', 'Enter the date');
    const asks = l.condition === 'OTHER' ? Boolean(method && DATE_VALUE[method]) : Boolean(CONDITIONS[l.condition]?.value);
    const share = l.condition === 'PLACEMENT' || method === 'PERCENT_OF_DURATION';
    if (asks && (!number(l.value) || (share ? Number(l.value) > 100 : !/^\d+$/.test(l.value.trim())))) at('value', share ? 'Enter a percentage between 0 and 100' : 'Enter a whole number of days');
  });
  const total = totalOf(items);
  if (!Object.keys(out).length && total !== 10000n) out.items = `The shares add up to ${total === null ? 'no number' : pct(fromPaise(total))}. They must be 100% together.`;
  return out;
}
const totalOf = (items: Line[]) => {
  const shares = items.map((i) => (i.percentage.trim() ? paise(i.percentage) : 0n));
  return shares.every((s) => s !== null) ? shares.reduce<bigint>((a, b) => a + b!, 0n) : null;
};

/* ── The payment terms of one row ──────────────────────────────────────────────────────────────────────────────────── */
export const rowName = (r: Pick<AnnexureRow, 'sr_no' | 'programme'>) => `Sr. No. ${r.sr_no}, ${r.programme}`;

function RowTerms({ r, onClose, onDone }: { r: AnnexureRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [first] = useState(() => (r.terms ? r.terms.items.map(toLine) : [empty()]));
  const form = useForm<{ items: Line[] }>({ items: first });
  const items = form.values.items;
  const put = (next: Line[]) => {
    form.set('items', next);
    form.setErrors({});
  };
  const total = totalOf(items);
  return (
    <FormDialog
      title={`Payment terms: ${rowName(r)}`}
      form={form}
      size="wide"
      saveLabel="Save payment terms"
      onClose={onClose}
      check={(v) => mistakes(v.items)}
      save={async () => {
        toast((await api.put(`/annexure-rows/${r.id}/payment-terms`, { items: items.map(toItem) })).message);
        onDone();
      }}
    >
      <div className="dialog-text">
        <p>{r.duration ? `Duration: ${r.duration}. ` : ''}Batches configured from now on follow these terms. A batch that is already configured keeps its own.</p>
      </div>
      {items.map((l, n) => {
        const change = (v: Partial<Line>) => {
          form.set('items', items.map((x, k) => (k === n ? { ...x, ...v } : x)));
          form.setErrors(Object.fromEntries(Object.entries(form.errors).filter(([k]) => k !== 'items' && !Object.keys(v).some((x) => k === `${n}.${x}`))));
        };
        const own = Object.fromEntries(Object.entries(form.errors).filter(([k]) => k.startsWith(`${n}.`)).map(([k, m]) => [k.slice(`${n}.`.length), m]));
        const line: Form<Line> = { values: l, set: (k, v) => change({ [k]: v }), patch: change, errors: own, setErrors: () => undefined, changed: false };
        const other = l.condition === 'OTHER';
        const value = other ? DATE_VALUE[l.date_method] : CONDITIONS[l.condition]?.value;
        return (
          <section key={l.key} className="item-card" aria-label={`Payment ${n + 1}`}>
            <header>
              <b>Payment {n + 1}</b>
              {items.length > 1 ? (
                <button type="button" className="btn danger sm" onClick={() => put(items.filter((_x, k) => k !== n))} aria-label={`Remove payment ${n + 1}`}>
                  Remove
                </button>
              ) : null}
            </header>
            <div className="form-grid">
              <TextField form={line} name="percentage" label="Share of the fee (%)" required inputMode="decimal" maxLength={6} />
              <SelectField
                form={line}
                name="condition"
                label="Payable"
                required
                empty="Choose the condition"
                options={Object.entries(CONDITIONS).filter(([k]) => n > 0 || k !== 'PREVIOUS').map(([k, c]) => ({ value: k, label: c.label }))}
                onPick={(condition) => change({ condition, value: '', date_method: '' })}
              />
              {other ? <TextField form={line} name="text" label="Milestone or condition" required maxLength={150} hint="As it reads on the invoice, for example: Submission of the project report." /> : null}
              {other ? <SelectField form={line} name="date_method" label="Due" required empty="Choose when" options={DATE_METHODS.filter((m) => n > 0 || m !== 'DAYS_AFTER_PREVIOUS').map((m) => ({ value: m, label: label(m) }))} /> : null}
              {value ? <TextField form={line} name="value" label={value} required inputMode="decimal" maxLength={7} /> : null}
              {other && l.date_method === 'FIXED_DATE' ? <TextField form={line} name="fixed_date" label="Date" type="date" required /> : null}
            </div>
          </section>
        );
      })}
      <div className="row-actions" style={{ alignItems: 'center', gap: 14 }}>
        <button type="button" className="btn ghost" onClick={() => put([...items, empty()])} disabled={items.length >= 20}>
          <Icon name="plus" size={16} /> Add payment
        </button>
        <b className={total === 10000n ? undefined : 'err'} aria-live="polite">
          Total: {total === null ? '–' : pct(fromPaise(total))}
          {total === 10000n ? '' : ' (must be 100%)'}
        </b>
      </div>
      {form.errors.items ? <div style={{ marginTop: 14 }}><Notice tone="error">{form.errors.items}</Notice></div> : null}
    </FormDialog>
  );
}

/* ── The rates of one row ──────────────────────────────────────────────────────────────────────────────────────────── */
function RowRates({ r, columns, onClose, onDone }: { r: AnnexureRow; columns: { label: string; rate?: boolean }[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const rates = columns.map((c, n) => ({ ...c, n })).filter((c) => c.rate);
  const form = useForm<Record<string, string>>(Object.fromEntries(rates.map((c) => [`r${c.n}`, r.cells[c.n] ?? ''])));
  const changed = rates.filter((c) => form.values[`r${c.n}`]!.trim() !== (r.cells[c.n] ?? ''));
  return (
    <FormDialog
      title={`Edit rate: ${rowName(r)}`}
      form={form}
      saveLabel="Save rate"
      onClose={onClose}
      check={(v) => {
        const out: Record<string, string> = {};
        for (const c of changed) if (!/^(\d[\d,]*(\.\d{1,2})?|\D+)$/.test(v[`r${c.n}`]!.trim())) out[`r${c.n}`] = 'Enter an amount such as 1,40,000.00, or words such as Not Quoted';
        if (!changed.length) out[`r${rates[0]!.n}`] = 'The rate is the same as before';
        return out;
      }}
      save={async () => {
        toast((await api.put(`/annexure-rows/${r.id}/rates`, { rates: changed.map((c) => ({ column: c.n, value: form.values[`r${c.n}`]!.trim() })) })).message);
        onDone();
      }}
    >
      <div className="dialog-text">
        <p>The old and the new rate are kept in the Audit Log. The fee of a batch and its invoices do not change: the fee is entered in Configure or Change.</p>
        <p>A Word file uploaded later brings its own rates again, so correct it in the file too.</p>
      </div>
      <div className="form-grid">
        {rates.map((c) => (
          <TextField key={c.n} form={form} name={`r${c.n}`} label={c.label} required wide maxLength={50} />
        ))}
      </div>
    </FormDialog>
  );
}

export const TermsList = ({ items }: { items: MilestoneItem[] }) => (
  <ul className="row-terms">
    {items.map((i) => (
      <li key={i.sequence}>
        <b>{pct(i.percentage)}</b> {i.name}
        {i.date_method === 'FIXED_DATE' ? `, ${date(i.fixed_date)}` : ''}
      </li>
    ))}
  </ul>
);

/* The widths of the file, in proportion, so that the whole table fits beside its payment terms: narrow columns keep room for a word. */
const weight = (width: number) => (width < 1000 ? 900 : Math.min(Math.max(width, 1500), 3600));

/* ── The table ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function AnnexureTable({ a }: { a: AnnexureType }) {
  const can = useCan();
  const data = useLoad<AnnexureRows & { gone?: string[] }>(`/annexure-types/${a.id}/rows`);
  const [edit, setEdit] = useState<AnnexureRow | null>(null);
  const [rates, setRates] = useState<AnnexureRow | null>(null);
  const [remove, setRemove] = useState<AnnexureRow | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const toast = useToast();
  const mayFile = can('annexure_config.configure');
  const mayTerms = can('milestone_config.configure') && can('milestone_config.activate');
  const table = data.data?.table;
  const courses = (data.data?.rows ?? []).filter((r) => r.kind === 'COURSE');
  return (
    <Card
      title={`${a.name} table`}
      sub={table ? `From ${table.file_name}, uploaded ${dateTime(table.uploaded_at)}. ${count(courses.filter((r) => r.terms).length)} of ${count(courses.length)} rows have their own payment terms; the others follow the general payment terms.` : 'The table of the Annexure as it is in its Word file, with payment terms for each row.'}
      actions={
        mayFile && data.data ? (
          <UploadButton
            path={`/annexure-types/${a.id}/table`}
            accept=".docx"
            done="The Annexure table is taken over."
            onDone={(r) => {
              setGone((r.data as { gone?: string[] } | null)?.gone ?? []);
              data.reload();
            }}
          >
            {table ? 'Upload a new file' : 'Upload the Word file'}
          </UploadButton>
        ) : null
      }
    >
      {edit ? <RowTerms r={edit} onClose={() => setEdit(null)} onDone={data.reload} /> : null}
      {rates && table ? <RowRates r={rates} columns={table.columns} onClose={() => setRates(null)} onDone={data.reload} /> : null}
      {remove ? (
        <ConfirmDialog
          title={`Remove the payment terms of Sr. No. ${remove.sr_no}?`}
          yes="Remove payment terms"
          danger
          onClose={() => setRemove(null)}
          save={async () => {
            toast((await api.del(`/annexure-rows/${remove.id}/payment-terms`)).message);
            data.reload();
          }}
        >
          <p>{remove.programme} then follows the general payment terms of {a.name}. Batches already configured keep theirs.</p>
        </ConfirmDialog>
      ) : null}
      {gone.length ? (
        <Notice tone="warn">
          These rows had payment terms and are not in the new file: {gone.join('; ')}. They come back with their terms when a file has them again.
        </Notice>
      ) : null}
      <Ready of={data}>
        {(d) =>
          !d.table ? (
            <p className="muted">No table yet. {mayFile ? 'Upload the Word file (.docx) of the Annexure: its columns, rows and headings are shown here as they are.' : 'Someone who may configure Annexures can upload its Word file.'}</p>
          ) : (
            <div className="tbl-wrap" tabIndex={0} role="region" aria-label={`Table of ${a.name}`}>
              <table className="tbl annexure">
                <caption className="sr-only">Table of {a.name}</caption>
                <colgroup>
                  {d.table.columns.map((c, n) => (
                    <col key={n} style={{ width: `${((78 * weight(c.width)) / d.table!.columns.reduce((s, x) => s + weight(x.width), 0)).toFixed(2)}%` }} />
                  ))}
                  <col style={{ width: '22%' }} />
                </colgroup>
                <thead>
                  <tr>
                    {d.table.columns.map((c, n) => (
                      <th key={n} scope="col">{c.label}</th>
                    ))}
                    <th scope="col" className="keep">Payment terms</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r) =>
                    r.kind === 'HEADING' ? (
                      <tr key={r.id} className="group">
                        {r.cells.slice(1).some(Boolean) ? r.cells.map((c, n) => <th key={n}>{c}</th>) : <th colSpan={r.cells.length} scope="colgroup">{r.cells[0]}</th>}
                        <th className="keep" />
                      </tr>
                    ) : (
                      <tr key={r.id}>
                        {r.cells.map((c, n) => (
                          <td key={n}>
                            {c}
                            {mayFile && n === d.table!.columns.findIndex((x) => x.rate) ? (
                              <div className="row-actions">
                                <button type="button" className="btn ghost sm" onClick={() => setRates(r)} aria-label={`Edit the rate of ${rowName(r)}`}>
                                  Edit rate
                                </button>
                              </div>
                            ) : null}
                          </td>
                        ))}
                        <td className="keep">
                          {r.terms ? <TermsList items={r.terms.items} /> : <span className="muted small">General payment terms</span>}
                          {mayTerms ? (
                            <div className="row-actions">
                              <button type="button" className={r.terms ? 'btn ghost sm' : 'btn sm'} onClick={() => setEdit(r)} aria-label={`${r.terms ? 'Change' : 'Set'} the payment terms of ${rowName(r)}`}>
                                {r.terms ? 'Change' : 'Set payment terms'}
                              </button>
                              {r.terms ? (
                                <button type="button" className="btn ghost sm" onClick={() => setRemove(r)} aria-label={`Remove the payment terms of ${rowName(r)}`}>
                                  Remove
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )
        }
      </Ready>
    </Card>
  );
}

/* ── The row a batch follows ───────────────────────────────────────────────────────────────────────────────────────── */
export const NO_ROW = 'NONE';
/* The rows of an Annexure to choose from; `missing` says what stops saving, when nothing is chosen. */
export function useAnnexureRows(annexure: string, chosen: string) {
  const data = useLoad<AnnexureRows>(annexure ? `/annexure-types/${annexure}/rows` : null);
  const rows = (annexure && data.data?.rows.filter((r) => r.kind === 'COURSE')) || [];
  return {
    rows,
    columns: data.data?.table?.columns ?? [],
    row: rows.find((r) => r.id === chosen) ?? null,
    missing: annexure && data.loading ? 'The rows of the Annexure are still being read. Try again in a moment.' : rows.length && !chosen ? 'Choose the Sr. No. of the Annexure' : null,
    failed: annexure && data.error ? `The rows of this Annexure could not be read: ${data.error.message}` : null,
  };
}
/* Everything the Annexure says of the chosen row, under the headings of its file. Its payment terms are shown after it. */
const RowDetails = ({ r, columns }: { r: AnnexureRow; columns: { label: string }[] }) => (
  <section className="wide" aria-label={`Details of Sr. No. ${r.sr_no}`}>
    <Details items={columns.map((c, n) => [c.label || `Column ${n + 1}`, r.cells[n] || '–'])} />
  </section>
);

export function RowField<T extends { annexure_row_id: string }>({ form, of, disabled, saved, onPick }: { form: Form<T>; of: ReturnType<typeof useAnnexureRows>; disabled?: boolean; saved?: boolean; onPick?: () => void }): ReactNode {
  if (of.failed) return <Notice tone="warn">{of.failed}</Notice>;
  if (!of.rows.length) return null;
  return (
    <>
    <SelectField
      form={form as unknown as Form<{ annexure_row_id: string }>}
      name="annexure_row_id"
      label="Sr. No. in the Annexure"
      required
      wide
      disabled={disabled}
      empty="Choose the Sr. No."
      options={[
        /* Its row is in no later file: the batch may keep it. */
        ...(saved && !of.row && form.values.annexure_row_id !== NO_ROW ? [{ value: form.values.annexure_row_id, label: 'The row this batch has (not in the present table)' }] : []),
        ...of.rows.map((r) => ({ value: r.id, label: `${r.sr_no}. ${r.programme}${r.duration ? ` (${r.duration})` : ''}` })), { value: NO_ROW, label: 'None of these rows: the general payment terms' }]}
      onPick={onPick}
      hint={saved ? 'Its Sr. No. and duration are printed on the invoices. Another one brings its own payment terms.' : of.row && !of.row.terms ? 'This row has no payment terms of its own, so the general ones apply.' : 'Its payment terms apply, and its Sr. No. and duration are printed on the invoices.'}
    />
    {of.row ? <RowDetails r={of.row} columns={of.columns} /> : null}
    </>
  );
}
