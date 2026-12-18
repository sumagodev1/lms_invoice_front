import type { ReactNode } from 'react';
import { actionLabel, date, dateTime, fieldLabel, inr, label } from '../format';
import type { HistoryRow } from '../types';
import { Table, type Column } from './table';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T/;
const CODE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MONEY = /(^|_)(amount|total|taxable|gst|cgst|sgst|igst|outstanding|received|price)$|^fee_per_student$/;
const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
/* Ids and checksums stay in the stored row; they say nothing to a reader. */
const technical = (k: string, v: unknown) => k === 'sha256' || (typeof v === 'string' && UUID.test(v));

/* A stored value as text a person can read. */
export function valueText(v: unknown, key = ''): string {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.map((x) => valueText(x, key)).join(', ') : '–';
  if (typeof v === 'object')
    return Object.entries(v as Record<string, unknown>)
      .filter(([k, x]) => !technical(k, x) && !isEmpty(x))
      .map(([k, x]) => `${fieldLabel(k)}: ${valueText(x, k)}`)
      .join('; ');
  const s = String(v);
  if (ISO_DAY.test(s)) return date(s);
  if (ISO_TIME.test(s)) return dateTime(s);
  if (MONEY.test(key) && /^-?\d+(\.\d{1,2})?$/.test(s)) return inr(s);
  return /status|kind|mode|type|method|treatment|basis|unit|source|workflow|trigger/.test(key) && CODE.test(s) ? label(s) : s;
}

/* What changed: each field with the old and the new value. */
export function Change({ before, after }: { before: Record<string, unknown> | null; after: Record<string, unknown> | null }) {
  const old = before ?? {};
  const now = after ?? {};
  /* A changed id still shows that the field changed; a lone id, and what was never filled in, is left out. */
  const ids = (k: string) => technical(k, old[k]) || technical(k, now[k]);
  const keys = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((k) => (ids(k) ? k in old && k in now && k !== 'sha256' : !(isEmpty(old[k]) && isEmpty(now[k]))));
  if (!keys.length) return <>–</>;
  return (
    <div className="change">
      {keys.map((k) => (
        <div key={k}>
          {fieldLabel(k)}:{' '}
          {ids(k) ? <ins>changed</ins> : null}
          {!ids(k) && before && k in before ? (
            <>
              {after && !(k in after) ? valueText(before[k], k) : <del>{valueText(before[k], k)}</del>}
              {after && k in after ? ' → ' : ''}
            </>
          ) : null}
          {!ids(k) && after && k in after ? <ins>{valueText(after[k], k)}</ins> : null}
        </div>
      ))}
    </div>
  );
}

export const historyColumns: Column<HistoryRow>[] = [
  { key: 'created_at', label: 'When', nowrap: true, cell: (r) => dateTime(r.created_at) },
  { key: 'action', label: 'What', cell: (r) => actionLabel(r.action) },
  { key: 'change', label: 'Change', cell: (r) => <Change before={r.before} after={r.after} /> },
  { key: 'reason', label: 'Reason', cell: (r) => r.reason ?? '–' },
  { key: 'user', label: 'By', cell: (r) => r.user_name ?? 'System' },
];
export const HistoryTable = ({ rows, caption, empty = 'Nothing has been recorded yet.' }: { rows: HistoryRow[]; caption: string; empty?: ReactNode }) => (
  <Table caption={caption} rows={rows} rowKey={(r) => String(r.id)} columns={historyColumns} empty={empty} />
);
