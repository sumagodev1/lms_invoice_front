import { Link, useParams } from 'react-router-dom';
import { DownloadButton } from '../components/files';
import { FilterBar, type FilterKey } from '../components/filters';
import { Pager, Table, type Column } from '../components/table';
import { Badge, PageHead, Ready } from '../components/ui';
import { count, date, dateTime, inr, label, month, pct } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { ReportColumn, ReportInfo, ReportMeta, ReportRow } from '../types';

/* ── The reports (PRD §15) ─────────────────────────────────────────────────────────────────────────────────────────── */
export function ReportList() {
  const reports = useLoad<ReportInfo[]>('/reports');
  return (
    <>
      <PageHead title="Financial Reports" sub="Filter a report on screen, then take it along as Excel or PDF." />
      <Ready of={reports}>
        {(rows) => (
          <Table
            caption="Financial reports"
            rows={rows}
            rowKey={(r) => r.key}
            empty="There are no reports."
            columns={[
              { key: 'title', label: 'Report', cell: (r) => <Link to={`/reports/${r.key}`}>{r.title}</Link> },
              { key: 'date', label: 'Date range applies to', cell: (r) => r.date_filter },
              { key: 'notes', label: 'About', cell: (r) => r.notes.join(' ') || '–' },
            ]}
          />
        )}
      </Ready>
    </>
  );
}

const show = (c: ReportColumn, v: string | number | null): React.ReactNode => {
  if (v === null || v === undefined || v === '') return '–';
  switch (c.type) {
    case 'money':
      return inr(String(v));
    case 'percent':
      return pct(String(v));
    case 'int':
      return count(Number(v));
    case 'date':
      return date(String(v));
    case 'datetime':
      return dateTime(String(v));
    case 'month':
      return month(String(v));
    case 'code':
      return /status/.test(c.key) ? <Badge status={String(v)} /> : label(String(v));
    default:
      return String(v);
  }
};
const NUMBERS = new Set(['money', 'percent', 'int']);

export function ReportPage() {
  const { key } = useParams();
  const can = useCan();
  const reports = useLoad<ReportInfo[]>('/reports');
  const info = reports.data?.find((r) => r.key === key);
  const filters = useFilters(['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'batch_id', 'annexure_type_id', 'milestone_code', 'status']);
  const report = useLoad<ReportRow[], ReportMeta>(`/reports/${key}`, { ...filters.values, page: filters.page });
  const shown: FilterKey[] = ['search', 'from', 'to', 'program_id', 'course_id', 'centre_id', 'batch_id', 'annexure_type_id', ...(info?.milestone_filter ? (['milestone_code'] as const) : [])];
  return (
    <>
      <PageHead
        title={info?.title ?? report.meta?.title ?? 'Report'}
        sub={info ? [...info.notes, `From and to: ${info.date_filter.charAt(0).toLowerCase()}${info.date_filter.slice(1)}.`].join(' ') : undefined}
        back={{ to: '/reports', label: 'Financial reports' }}
        actions={
          can('reports.export') ? (
            <>
              <DownloadButton path={`/reports/${key}/export`} query={{ ...filters.values, format: 'xlsx' }} className="btn ghost">
                Excel
              </DownloadButton>
              <DownloadButton path={`/reports/${key}/export`} query={{ ...filters.values, format: 'pdf' }} className="btn ghost">
                PDF
              </DownloadButton>
            </>
          ) : null
        }
      />
      <FilterBar filters={filters} show={shown} extra={info?.statuses.length ? [{ key: 'status', label: 'Status', all: 'All statuses', options: info.statuses }] : []} />
      <Ready of={report}>
        {(rows, meta) => {
          if (!meta) return null;
          const columns = meta.columns.map((c): Column<ReportRow> => ({ key: c.key, label: c.label, num: NUMBERS.has(c.type), nowrap: ['date', 'datetime', 'month'].includes(c.type) || /^(batch|annexure)/.test(c.key), cell: (r) => show(c, r[c.key] ?? null) }));
          const totals = Object.fromEntries(meta.columns.filter((c) => meta.totals?.[c.key] !== undefined && meta.totals[c.key] !== null).map((c) => [c.key, show(c, meta.totals[c.key] ?? null)]));
          const first = meta.columns[0]?.key ?? '';
          return (
            <>
              <Table caption={meta.title} pin columns={columns} rows={rows} rowKey={(_r, i) => String(i)} empty="Nothing matches these filters." total={Object.keys(totals).length ? { ...totals, [first]: totals[first] ?? 'Total' } : undefined} />
              <Pager meta={meta} onPage={filters.setPage} />
            </>
          );
        }}
      </Ready>
    </>
  );
}
