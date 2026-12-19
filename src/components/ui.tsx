import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ApiError } from '../api';
import { useTitle, type Loaded } from '../hooks';
import { label } from '../format';

/* ── Icons (decoration; the words beside them carry the meaning) ───────────────────────────────────────────────────── */
const ICONS = {
  dashboard: ['M3 3h7v9H3z', 'M14 3h7v5h-7z', 'M14 12h7v9h-7z', 'M3 16h7v5H3z'],
  invoicing: ['M4 4h16v16H4z', 'M4 10h16', 'M10 10v10'],
  batches: ['M12 2 2 7l10 5 10-5-10-5z', 'm2 17 10 5 10-5', 'm2 12 10 5 10-5'],
  grid: ['M3 5h18', 'M3 12h18', 'M3 19h18', 'M9 5v14', 'M15 5v14'],
  po: ['M6 2h9l5 5v15H6z', 'M14 2v6h6', 'M9 13h7', 'M9 17h7'],
  invoice: ['M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z', 'M9 8h6', 'M9 12h6'],
  payment: ['M2 6h20v12H2z', 'M2 10h20', 'M6 15h4'],
  report: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2'],
  masters: ['M4 6h16', 'M4 12h16', 'M4 18h10'],
  rupee: ['M6 4h12', 'M6 9h12', 'M7 4c5 0 8 1.5 8 4.5S12 13 7 13l8 8'],
  milestone: ['M5 3v18', 'M5 4h13l-3 4 3 4H5'],
  template: ['M4 3h16v18H4z', 'M8 7h8', 'M8 11h8', 'M8 15h4'],
  link: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  annexure: ['M15 3H5v18h14V7z', 'M15 3v4h4', 'M9 12h6', 'M9 16h6'],
  settings: ['M4 7h10', 'M18 7h2', 'M4 17h2', 'M10 17h10', 'M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  roles: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', 'm9 12 2 2 4-4'],
  audit: ['M12 8v4l3 2', 'M3.05 11a9 9 0 1 1 .5 4', 'M3 4v5h5'],
  menu: ['M3 6h18', 'M3 12h18', 'M3 18h18'],
  close: ['M18 6 6 18', 'm6 6 12 12'],
  left: ['m15 18-6-6 6-6'],
  right: ['m9 18 6-6-6-6'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'],
  download: ['M12 3v12', 'm7 10 5 5 5-5', 'M4 21h16'],
  check: ['m5 12 5 5L20 7'],
  plus: ['M12 5v14', 'M5 12h14'],
  bell: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  inbox: ['M22 12h-6l-2 3h-4l-2-3H2', 'M5.5 5 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-7z'],
} as const;
export type IconName = keyof typeof ICONS;
export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[name].map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

/* ── Page parts ────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function PageHead({ title, sub, back, actions }: { title: string; sub?: ReactNode; back?: { to: string; label: string }; actions?: ReactNode }) {
  useTitle(title);
  return (
    <header className="page-head">
      <div>
        {back ? (
          <Link className="back" to={back.to}>
            <Icon name="left" size={15} /> {back.label}
          </Link>
        ) : null}
        <h1>{title}</h1>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
      {actions ? <div className="head-actions">{actions}</div> : null}
    </header>
  );
}

export const Card = ({ title, sub, actions, children, flush }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; flush?: boolean }) => (
  <section className={flush ? 'card flush' : 'card'}>
    {title || actions ? (
      <div className="card-head">
        <div>
          {title ? <h2>{title}</h2> : null}
          {sub ? <p className="sub">{sub}</p> : null}
        </div>
        {actions ? <div className="head-actions">{actions}</div> : null}
      </div>
    ) : null}
    {children}
  </section>
);

export function Notice({ tone, children }: { tone: 'info' | 'warn' | 'ok' | 'error'; children: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role={tone === 'error' ? 'alert' : tone === 'ok' ? 'status' : undefined}>
      {children}
    </div>
  );
}

/* A failed change: its message, and each field problem that no field on screen shows. */
export function Failure({ error, shown = [] }: { error: ApiError | null; shown?: string[] }) {
  if (!error) return null;
  const all = Object.entries(error.fields());
  const rest = all.filter(([k]) => !shown.includes(k));
  const general = rest.some(([k]) => k.startsWith('#'));
  return (
    <Notice tone="error">
      {error.status !== 422 || general ? error.message : all.length > rest.length ? 'Please correct the fields marked below.' : rest.length ? 'This was not accepted:' : error.message}
      {rest.length ? (
        <ul>
          {rest.map(([k, m]) => (
            <li key={k}>{m === 'Required' ? `${label(k.split('.').pop())} is required` : m}</li>
          ))}
        </ul>
      ) : null}
    </Notice>
  );
}

/* Loading, failed, or the page with its data. */
export function Ready<T, M>({ of, children }: { of: Loaded<T, M>; children: (data: T, meta: M | undefined) => ReactNode }) {
  if (of.data !== null) return <div className={of.loading ? 'stale' : undefined}>{of.error ? <LoadError of={of} /> : null}{children(of.data, of.meta)}</div>;
  if (of.error) return <LoadError of={of} />;
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" /> Loading…
    </div>
  );
}
function LoadError<T, M>({ of }: { of: Loaded<T, M> }) {
  return (
    <Notice tone="error">
      {of.error?.message}{' '}
      {of.error?.status === 403 || of.error?.status === 404 ? null : (
        <button type="button" className="link-btn" onClick={of.reload}>
          Try again
        </button>
      )}
    </Notice>
  );
}

/* Name and value pairs. */
export const Details = ({ items }: { items: ([string, ReactNode] | null | false | undefined)[] }) => (
  <dl className="details">
    {items.map((i) =>
      i ? (
        <div key={i[0]}>
          <dt>{i[0]}</dt>
          <dd>{i[1] === null || i[1] === undefined || i[1] === '' ? '–' : i[1]}</dd>
        </div>
      ) : null,
    )}
  </dl>
);

/* ── Status ────────────────────────────────────────────────────────────────────────────────────────────────────────── */
type Tone = 'green' | 'amber' | 'red' | 'blue' | 'grey' | 'violet';
const TONES: Record<string, Tone> = {
  PAID: 'green', ACTIVE: 'green', APPROVED: 'green', SUCCESS: 'green', ACCEPTED: 'green', OK: 'green', ISSUED: 'green', SENT: 'green',
  DUE: 'amber', SUBMITTED: 'amber', PARTIAL: 'amber', OPEN: 'amber', DRAFT: 'amber', PENDING: 'amber', UPCOMING: 'violet', EXPECTED_NOT_INVOICED: 'violet',
  GENERATED: 'blue', PAYMENT_PENDING: 'blue', PARTIALLY_PAID: 'blue', INVOICED_PAYMENT_PENDING: 'blue', RUNNING: 'blue', SENDING: 'blue',
  OVERDUE: 'red', REJECTED: 'red', FAILED: 'red', ERROR: 'red', REVERSED: 'red',
  NOT_DUE: 'grey', NOT_ELIGIBLE: 'grey', CANCELLED: 'grey', INACTIVE: 'grey', WITHDRAWN: 'grey', DISMISSED: 'grey', REVERSAL: 'grey',
};
export const Badge = ({ status, children, title }: { status: string | null | undefined; children?: ReactNode; title?: string }) =>
  status ? (
    <span className={`badge ${TONES[status] ?? 'grey'}`} title={title}>
      {children ?? label(status)}
    </span>
  ) : (
    <>–</>
  );
export const OnOff = ({ on, yes = 'Active', no = 'Switched off' }: { on: boolean; yes?: string; no?: string }) => <Badge status={on ? 'ACTIVE' : 'INACTIVE'}>{on ? yes : no}</Badge>;

/* ── Tabs within a page ────────────────────────────────────────────────────────────────────────────────────────────── */
export function Tabs<K extends string>({ tabs, value, onChange, name }: { tabs: { key: K; label: ReactNode }[]; value: K; onChange: (k: K) => void; name: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={name}>
      {tabs.map((t, i) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.key === value}
          tabIndex={t.key === value ? 0 : -1}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!step) return;
            const next = (i + step + tabs.length) % tabs.length;
            onChange(tabs[next]!.key);
            (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ── Dialogs ───────────────────────────────────────────────────────────────────────────────────────────────────────── */
const openDialogs: symbol[] = [];
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

/*
 * A dialog: focus moves in when it opens ([data-autofocus], else the first field) and back when it closes; Tab stays inside
 * the top one. It closes with ✕, Escape or its own buttons, never by a click outside, so a slip of the mouse loses nothing.
 */
export function Modal({ title, onClose, children, size, alert }: { title: string; onClose: () => void; children: ReactNode; size?: 'wide' | 'full'; alert?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const me = Symbol('dialog');
    openDialogs.push(me);
    const before = document.activeElement as HTMLElement | null;
    const el = box.current!;
    (el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])') ?? el).focus();
    const onKey = (e: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== me) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0] ?? el;
      const last = items[items.length - 1] ?? el;
      const at = document.activeElement;
      if (!el.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && (at === first || at === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('dialog-open');
    return () => {
      window.removeEventListener('keydown', onKey);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      if (!openDialogs.length) document.body.classList.remove('dialog-open');
      if (before && document.contains(before)) before.focus();
    };
  }, []);
  return (
    <div className="backdrop">
      <div ref={box} className={`modal ${size ?? ''}`} role={alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ── Short confirmations at the corner of the page ─────────────────────────────────────────────────────────────────── */
const ToastCtx = createContext<(text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  const next = useRef(0);
  const add = useCallback((text: string) => {
    if (!text) return;
    const id = ++next.current;
    setItems((l) => [...l.slice(-2), { id, text }]);
    setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 6000);
  }, []);
  const list = useMemo(
    () => (
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast">
            <Icon name="check" size={16} /> {t.text}
          </div>
        ))}
      </div>
    ),
    [items],
  );
  return (
    <ToastCtx.Provider value={add}>
      {children}
      {list}
    </ToastCtx.Provider>
  );
}
