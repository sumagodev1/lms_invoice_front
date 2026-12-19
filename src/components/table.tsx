import type { ReactNode } from 'react';
import type { PageMeta } from '../api';
import { useFilters } from '../hooks';
import { Icon } from './ui';

export interface Column<T> {
  key: string;
  label: ReactNode;
  cell: (row: T, index: number) => ReactNode;
  num?: boolean;
  /* A checkbox, in the middle. */
  tick?: boolean;
  /* Kept on one line. */
  nowrap?: boolean;
  /* Left out on a phone; what it says then belongs in another cell, marked `on-phone`. */
  wide?: boolean;
}
const classOf = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ') || undefined;

/*
 * A list. Wide ones scroll sideways inside their own frame, with the first column kept in view (`pin`); `total` is a last row
 * under the same columns.
 */
export function Table<T>({ columns, rows, rowKey, empty, total, caption, pin, dim }: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  empty: ReactNode;
  total?: Partial<Record<string, ReactNode>>;
  caption: string;
  pin?: boolean;
  dim?: (row: T) => boolean;
}) {
  if (!rows.length) return <div className="empty small">{empty}</div>;
  return (
    <div className={pin ? 'tbl-wrap pin' : 'tbl-wrap'} tabIndex={0} role="region" aria-label={caption}>
      <table className="tbl">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={classOf(c.num && 'num', c.tick && 'tick', c.wide && 'off-phone')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className={dim?.(r) ? 'dim' : undefined}>
              {columns.map((c) => (
                <td key={c.key} className={classOf(c.num && 'num', c.tick && 'tick', c.nowrap && 'nowrap', c.wide && 'off-phone')}>
                  {c.cell(r, i)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {total ? (
          <tfoot>
            <tr>
              {columns.map((c) => (
                <td key={c.key} className={classOf(c.num && 'num', c.wide && 'off-phone')}>
                  {total[c.key] ?? ''}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

export function Pager({ meta, onPage }: { meta?: PageMeta; onPage: (n: number) => void }) {
  if (!meta || meta.total === 0) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.page * meta.limit, meta.total);
  return (
    <nav className="pager" aria-label="Pages">
      <span>
        {from > meta.total ? 'No records on this page' : `${from}–${to} of ${meta.total}`}
      </span>
      {meta.totalPages > 1 ? (
        <span className="pager-buttons">
          <button type="button" className="btn ghost sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
            <Icon name="left" size={14} /> Previous
          </button>
          <span>
            Page {meta.page} of {meta.totalPages}
          </span>
          <button type="button" className="btn ghost sm" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>
            Next <Icon name="right" size={14} />
          </button>
        </span>
      ) : null}
    </nav>
  );
}
export type Filters<K extends string> = ReturnType<typeof useFilters<K>>;
