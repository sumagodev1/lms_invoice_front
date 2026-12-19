import { Link } from 'react-router-dom';
import { api, type PageMeta } from '../api';
import { Pager } from '../components/table';
import { Badge, Notice, PageHead, Ready } from '../components/ui';
import { dateTime } from '../format';
import { countsChanged, useAction, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { Notification } from '../types';

/* What each kind is called here, and the colour of its state. */
const KINDS: Record<string, [label: string, status: string]> = {
  BATCH_WAITING: ['To configure', 'PENDING'],
  BATCH_STARTED: ['Course started', 'ACTIVE'],
  BATCH_ENDED: ['Course ended', 'ACTIVE'],
  BATCH_CHANGED: ['To review', 'PENDING'],
  STUDENTS_CHANGED: ['Students changed', 'UPCOMING'],
  INVOICE_ISSUED: ['Invoice issued', 'GENERATED'],
  INVOICE_FAILED: ['Not issued', 'FAILED'],
  MAIL_FAILED: ['Mail not sent', 'FAILED'],
  MILESTONE_UPCOMING: ['Coming up', 'UPCOMING'],
  MILESTONE_DUE: ['Due', 'DUE'],
  PAYMENT_OVERDUE: ['Payment late', 'OVERDUE'],
};

/* ── What happened by itself, and what is coming up or late (docs/OPEN_QUESTIONS.md, Q-44) ─────────────────────────── */
export function NotificationsPage() {
  const can = useCan();
  const filters = useFilters(['unread']);
  const list = useLoad<Notification[], PageMeta & { unread: number }>('/notifications', { ...filters.values, page: filters.page });
  const { busy, error, run } = useAction();
  const read = (ids?: string[]) =>
    run(async () => {
      await api.post('/notifications/read', ids ? { ids } : {});
      list.reload();
      countsChanged();
    });
  const target = (n: Notification): [string, string] | null =>
    n.kind === 'BATCH_WAITING'
      ? ['/lobby', 'Open the started courses']
      : n.invoice_id && can('invoices.view')
        ? [`/invoices/${n.invoice_id}`, 'Open the invoice']
        : n.milestone_id && can('invoices.view')
          ? [`/invoicing/milestones/${n.milestone_id}`, 'Open the milestone']
          : n.batch_id && can('batches.view')
            ? [`/batches/${n.batch_id}`, 'Open the batch']
            : null;
  return (
    <>
      <PageHead
        title="Notifications"
        sub="Courses that started or ended, invoices issued by the system, and reminders. A reminder disappears once it is dealt with."
        actions={
          <>
            <button type="button" className="btn ghost" aria-pressed={filters.values.unread === 'true'} onClick={() => filters.set({ unread: filters.values.unread === 'true' ? '' : 'true' })}>
              {filters.values.unread === 'true' ? 'Show all' : 'Only unread'}
            </button>
            {list.meta?.unread ? (
              <button type="button" className="btn" disabled={busy} onClick={() => void read()}>
                Mark all as read
              </button>
            ) : null}
          </>
        }
      />
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <Ready of={list}>
        {(rows, meta) =>
          rows.length ? (
            <>
              <ul className="notices">
                {rows.map((n) => {
                  const to = target(n);
                  const [name, status] = KINDS[n.kind] ?? [n.kind, ''];
                  return (
                    <li key={n.id} className={n.is_read ? undefined : 'unread'}>
                      <div>
                        <Badge status={status}>{name}</Badge> <b>{n.title}</b>
                        {n.is_read ? null : <span className="sr-only"> (not read)</span>}
                        <p>{n.body}</p>
                        <small className="muted">{dateTime(n.created_at)}</small>
                      </div>
                      <div className="row-actions">
                        {to ? (
                          <Link className="btn ghost sm" to={to[0]} aria-label={`${to[1]}: ${n.title}`} onClick={() => (n.is_read ? undefined : void read([n.id]))}>
                            Open
                          </Link>
                        ) : null}
                        {n.is_read ? null : (
                          <button type="button" className="btn ghost sm" disabled={busy} aria-label={`Mark as read: ${n.title}`} onClick={() => void read([n.id])}>
                            Mark as read
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <Pager meta={meta} onPage={filters.setPage} />
            </>
          ) : (
            <div className="empty">{filters.active ? 'You have read everything.' : 'There are no notifications yet.'}</div>
          )
        }
      </Ready>
    </>
  );
}
