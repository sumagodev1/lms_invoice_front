/*
 * How values are shown: the same as on the PDFs (invoice_api/src/lib/format.ts): Indian digit grouping, dates DD/MM/YYYY.
 * Amounts stay decimal text throughout; what little arithmetic the panel does (a new outstanding amount while typing) is
 * done in whole paise with BigInt. Everything that is stored or printed is calculated by the server.
 */
const AMOUNT = /^(-?)(\d+)(?:\.(\d+))?$/;

const group = (whole: string): string => {
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return rest ? `${rest},${last3}` : last3;
};

/* "168000.00" → "₹1,68,000.00"; nothing → "–". */
export function inr(v: string | null | undefined): string {
  const m = AMOUNT.exec(v ?? '');
  if (!m) return v ? v : '–';
  const whole = m[2]!.replace(/^0+(?=\d)/, '');
  return `${m[1] ? '−' : ''}₹${group(whole)}.${(m[3] ?? '').padEnd(2, '0').slice(0, 2)}`;
}

/* For axes and chart labels only: ₹1.68 L, ₹2.4 Cr. The exact amount is in the tooltip and the table. */
export function inrShort(v: number | string): string {
  const n = Number(v);
  const cut = (x: number) => String(Number(x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2)));
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (a >= 1e7) return `${sign}₹${cut(a / 1e7)} Cr`;
  if (a >= 1e5) return `${sign}₹${cut(a / 1e5)} L`;
  if (a >= 1e3) return `${sign}₹${cut(a / 1e3)}K`;
  return `${sign}₹${cut(a)}`;
}

/* What is known of these, as one line: "Web Development, Pune East". */
export const listed = (...parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(', ');

export const count = (n: number | null | undefined): string => (n === null || n === undefined ? '–' : group(String(Math.trunc(n))));

/* "50.00" → "50%", "12.50" → "12.5%", "33.33" → "33.33%". */
export const pct = (v: string | null | undefined): string => (v ? `${v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}%` : '–');

/* A typed amount as paise; null when it is not an amount with at most 2 decimals. */
export function paise(v: string): bigint | null {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(v.trim());
  return m ? BigInt(m[1]!) * 100n + BigInt((m[2] ?? '').padEnd(2, '0')) : null;
}
export const fromPaise = (p: bigint): string => {
  const a = p < 0n ? -p : p;
  return `${p < 0n ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};

/* A day: YYYY-MM-DD → DD/MM/YYYY, never moved by a time zone. */
export const date = (iso: string | null | undefined): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '–';
};

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/* A moment in Indian time, whatever the browser's time zone: "14/12/2026, 16:05". */
export const dateTime = (iso: string | null | undefined): string => {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return '–';
  const p: Record<string, string> = {};
  for (const { type, value } of clock.formatToParts(at)) p[type] = value;
  return `${p.day}/${p.month}/${p.year}, ${p.hour}:${p.minute}`;
};

/* Today in India, YYYY-MM-DD. */
export const today = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const month = (m: string): string => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(0, 4)}`;

/* PARTIALLY_PAID → Partially Paid, with the exceptions the server uses too (reports/report.types.ts). */
const LABELS: Record<string, string> = {
  NOT_DUE: 'Not Due',
  INTRA_STATE: 'CGST + SGST',
  INTER_STATE: 'IGST',
  NO_GST: 'No GST',
  EXPECTED_NOT_INVOICED: 'Expected, not invoiced',
  INVOICED_PAYMENT_PENDING: 'Invoiced, payment pending',
  NEFT: 'NEFT',
  RTGS: 'RTGS',
  IMPS: 'IMPS',
  UPI: 'UPI',
  API: 'API',
  PER_CANDIDATE: 'Per candidate',
  PER_MONTH: 'Per month',
  PER_DAY: 'Per day',
  MID_COURSE: 'Mid-course',
  COMPLETION_CERTIFICATION: 'Completion and certification',
  START_DATE: 'On the batch start date',
  PERCENT_OF_DURATION: 'After a percentage of the duration',
  DAYS_FROM_START: 'Days after the batch start date',
  END_DATE: 'On the batch end date',
  DAYS_FROM_END: 'Days after the batch end date',
  DAYS_AFTER_PREVIOUS: 'Days after the invoice before it',
  FIXED_DATE: 'On a fixed date',
  NO_FINANCIAL_CONFIG: 'no active financial configuration applies on the start date',
  NO_MILESTONE_CONFIG: 'no active milestone configuration applies on the start date',
  PINNED_SET_NOT_ACTIVE: 'the milestone configuration chosen in the financial configuration is not active',
  NOT_APPROVED: 'the batch is not approved',
};
export const label = (code: string | null | undefined): string =>
  !code
    ? '–'
    : (LABELS[code] ??
      code
        .toLowerCase()
        .split(/[_\s]+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' '));

const DONE: Record<string, string> = {
  create: 'created', update: 'updated', delete: 'deleted', approve: 'approved', reject: 'rejected', cancel: 'cancelled', generate: 'generated', regenerate: 'regenerated', activate: 'activated', deactivate: 'deactivated',
  add: 'added', reverse: 'reversed', submit: 'submitted', withdraw: 'withdrawn', upload: 'uploaded', remove: 'removed', login: 'signed in', logout: 'signed out', open: 'opened', download: 'downloaded', export: 'exported', test: 'tested', replace: 'corrected',
  link: 'linked', mail: 'to be mailed', schedule: 'schedule changed',
};
const ACRONYM = /\b(gst|cgst|sgst|igst|gstin|po|api|pan|ifsc|url|utr)\b/gi;
const sentence = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replace(ACRONYM, (x) => x.toUpperCase());
/* po_template.update_version → PO template: updated version. */
export const actionLabel = (action: string): string => {
  const [what = '', ...how] = action.split('.');
  const [verb = '', ...rest] = how.join('_').split('_');
  return `${sentence(what === 'auth' ? 'account' : what.replaceAll('_', ' '))}: ${[DONE[verb] ?? verb, ...rest].join(' ')}`;
};
/* approved_quantity → Approved quantity. */
export const fieldLabel = (key: string): string => sentence(key.replace(/_id$/, '').replaceAll('_', ' '));
export const duration = (value: number | null, unit: string | null): string => (value && unit ? `${value} ${value === 1 ? unit.toLowerCase().replace(/s$/, '') : unit.toLowerCase()}` : '–');

/*
 * An address as it is printed: the line breaks that were entered stay, without stray spaces; a longer line is broken after its
 * commas. The PDF does the same (invoice_api, src/lib/format.ts).
 */
export const addressLines = (address: string, most = 40): string[] =>
  address
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l) => {
      if (l.length <= most) return [l];
      const out: string[] = [];
      for (const part of l.replace(/,\s+|,(?=\D)/g, ',\n').split('\n')) {
        const last = out[out.length - 1];
        if (last !== undefined && last.length + 1 + part.length <= most) out[out.length - 1] = `${last} ${part}`;
        else out.push(part);
      }
      return out;
    });

/* A batch as every page names it: its batch id first, which identifies it (IPP-B-0043), then its name. */
export const batchText = (b: { external_code?: string | null; name?: string | null; batch_name?: string | null }, without = ''): string =>
  [b.external_code, b.name ?? b.batch_name].filter(Boolean).join(' · ') || without;
/* What finds this batch alone in a search: its batch id, else its name. */
export const batchSearch = (b: { external_code?: string | null; name?: string | null }): string => encodeURIComponent(b.external_code || b.name || '');
