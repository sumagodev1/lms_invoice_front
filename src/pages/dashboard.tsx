import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { PageMeta, Query } from '../api';
import { Bars, ChartCard, Columns, SERIES, Stacks, type Group } from '../components/charts';
import { FilterBar } from '../components/filters';
import { Pager, Table, type Column } from '../components/table';
import { Badge, Card, Details, Notice, PageHead, Ready, Tabs } from '../components/ui';
import { batchText, count, date, inr, label, listed, month, pct } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type {
  Charts, DashBatch, DashBatchDetail, DashCentre, DashCourse, DashMilestone, DashProgram, DashQuantity, InvoicingDashboard, MilestoneStatus, Permission, Receivable, ReceivableTotals, Section, Summary,
} from '../types';
import { QuantityHistory } from './invoicing';
import { PaymentTable } from './payments';

const PAYMENT = ['PAYMENT_PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'].map((value) => ({ value, label: label(value) }));
const FILTERS = ['from', 'to', 'program_id', 'course_id', 'centre_id', 'batch_id', 'annexure_type_id', 'milestone_code', 'invoice_status', 'payment_status'] as const;

interface TileProps {
  name: string;
  value: ReactNode;
  note?: string;
  to?: string;
  bad?: boolean;
}
const Tile = ({ name, value, note, to, bad }: TileProps) => {
  const inside = (
    <>
      <span>{name}</span>
      <b>{value}</b>
      {note ? <small>{note}</small> : null}
    </>
  );
  const cls = bad ? 'tile bad' : 'tile';
  return to ? (
    <Link className={cls} to={to}>
      {inside}
    </Link>
  ) : (
    <div className={cls}>{inside}</div>
  );
};

/* ── Management dashboard (PRD §13) ────────────────────────────────────────────────────────────────────────────────── */
const TABS: { key: string; label: string; needs: Permission }[] = [
  { key: 'overview', label: 'Overview', needs: 'management_dashboard.view_summary' },
  { key: 'batches', label: 'Batches', needs: 'management_dashboard.view_batches' },
  { key: 'programs', label: 'Programs, courses, centres', needs: 'management_dashboard.view_programs' },
  { key: 'quantities', label: 'Student quantities', needs: 'management_dashboard.view_quantities' },
  { key: 'milestones', label: 'Milestones', needs: 'management_dashboard.view_payments' },
  { key: 'receivables', label: 'Upcoming receivables', needs: 'management_dashboard.view_receivables' },
  { key: 'outstanding', label: 'Outstanding', needs: 'management_dashboard.view_outstanding' },
];

/* Each section has its own permission (PRD §14): only the sections of the role are offered. */
export function ManagementDashboard() {
  const can = useCan();
  const filters = useFilters([...FILTERS, 'tab', 'days'] as const);
  const { tab: chosen, days, ...query } = filters.values;
  const tabs = TABS.filter((t) => can(t.needs));
  const tab = tabs.find((t) => t.key === chosen)?.key ?? tabs[0]?.key;
  const bar = { ...filters, active: FILTERS.some((k) => filters.values[k]), clear: () => filters.set(Object.fromEntries(FILTERS.map((k) => [k, '']))) };
  return (
    <>
      <PageHead title="Management Dashboard" sub="Programs, batches, invoices, payments and what is still to come in. View only." />
      {tabs.length ? (
        <>
          <FilterBar
            filters={bar}
            show={['from', 'to', 'program_id', 'course_id', 'centre_id', 'batch_id', 'annexure_type_id', 'milestone_code']}
            extra={[
              { key: 'invoice_status', label: 'Invoice', all: 'All', options: [{ value: 'GENERATED', label: 'Generated' }, { value: 'NOT_GENERATED', label: 'Not generated' }] },
              { key: 'payment_status', label: 'Payment', all: 'All', options: PAYMENT },
            ]}
          />
          <Tabs name="Dashboard sections" tabs={tabs} value={tab!} onChange={(t) => filters.set({ tab: t === tabs[0]!.key ? '' : t })} />
          {tab === 'overview' ? <Overview query={query} /> : null}
          {tab === 'batches' ? <Batches query={query} page={filters.page} onPage={filters.setPage} /> : null}
          {tab === 'programs' ? <Programs query={query} /> : null}
          {tab === 'quantities' ? <Quantities query={query} page={filters.page} onPage={filters.setPage} /> : null}
          {tab === 'milestones' ? <Milestones query={query} page={filters.page} onPage={filters.setPage} /> : null}
          {tab === 'receivables' ? <Receivables query={query} days={days === '30' ? '30' : '7'} onDays={(d) => filters.set({ days: d === '7' ? '' : d })} /> : null}
          {tab === 'outstanding' ? <Outstanding query={query} /> : null}
        </>
      ) : (
        <Notice tone="info">Your role does not include any section of this dashboard.</Notice>
      )}
    </>
  );
}

function Overview({ query }: { query: Query }) {
  const summary = useLoad<Summary>('/dashboard/summary', query);
  const charts = useLoad<Charts>('/dashboard/charts', query);
  return (
    <>
      <Ready of={summary}>
        {(s) => (
          <>
            <div className="tiles">
              <Tile name="Invoiced" value={inr(s.total_invoice_amount)} note={`${count(s.total_generated_invoices)} ${s.total_generated_invoices === 1 ? 'invoice' : 'invoices'}`} />
              <Tile name="Payment received" value={inr(s.total_payment_received)} />
              <Tile name="Outstanding" value={inr(s.total_outstanding_amount)} />
              <Tile name="Overdue" value={inr(s.total_overdue_amount)} bad={Number(s.total_overdue_amount) > 0} />
              <Tile name="Upcoming receivables" value={inr(s.total_upcoming_receivables)} note={`Next ${s.upcoming_window_days} days`} />
            </div>
            <div className="tiles">
              <Tile name="Programs" value={count(s.total_programs)} />
              <Tile name="Courses" value={count(s.total_courses)} />
              <Tile name="Batches" value={count(s.total_batches)} />
              <Tile name="Students in batches" value={count(s.total_batch_student_quantity)} />
            </div>
          </>
        )}
      </Ready>
      <Ready of={charts}>{(c) => <ChartGrid c={c} />}</Ready>
    </>
  );
}

const serie = (key: keyof typeof SERIES, name = key as string) => ({ ...SERIES[key], key: name });
const MONEY = [serie('invoiced', 'invoice_amount'), serie('received'), serie('outstanding')];
const money = (r: { invoice_amount: string; received: string; outstanding: string }) => ({ invoice_amount: r.invoice_amount, received: r.received, outstanding: r.outstanding });

/* The months from the first to the last with anything in them, the empty ones between included. */
export function monthsBetween(a: string[]): string[] {
  const sorted = [...a].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return [];
  const out: string[] = [];
  for (let y = Number(first.slice(0, 4)), m = Number(first.slice(5, 7)); out.length < 120; m += 1) {
    if (m > 12) {
      m = 1;
      y += 1;
    }
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(key);
    if (key === last.slice(0, 7)) break;
  }
  return out;
}

const upcoming = (key: string, name: string, t: ReceivableTotals): Group => ({
  key,
  label: name,
  sub: `${t.count} ${t.count === 1 ? 'milestone' : 'milestones'}`,
  values: { pending: t.invoiced_payment_pending, expected: t.expected_not_invoiced, partly: t.partially_paid },
});

function ChartGrid({ c }: { c: Charts }) {
  const invoiced = new Map(c.monthly_invoices.map((m) => [m.month.slice(0, 7), m]));
  const collected = new Map(c.monthly_collection.map((m) => [m.month.slice(0, 7), m.received]));
  const months = monthsBetween([...invoiced.keys(), ...collected.keys()]);
  const byMonth: Group[] = months.map((m) => ({
    key: m,
    label: month(m),
    values: { invoiced: invoiced.get(m)?.amount ?? '0.00', received: collected.get(m) ?? '0.00' },
    note: invoiced.has(m) ? `${invoiced.get(m)!.count} ${invoiced.get(m)!.count === 1 ? 'invoice' : 'invoices'}` : undefined,
  }));
  const programs: Group[] = c.program_wise.map((p) => ({ key: p.program_id, label: p.program_name, values: money(p) }));
  const courses: Group[] = c.course_outstanding.map((x) => ({ key: x.course_id, label: x.course_name, sub: x.program_name, values: { outstanding: x.outstanding } }));
  const annexures: Group[] = c.annexure_wise.map((a) => ({ key: a.annexure_code, label: a.annexure_name, values: money(a) }));
  const centres: Group[] = c.centre_wise.map((x) => ({ key: x.centre_id ?? '-', label: x.centre_name ?? NO_CENTRE, sub: x.district_name ?? undefined, values: money(x) }));
  const several = new Set(c.milestone_collection.map((m) => m.annexure_code)).size > 1;
  const milestones: Group[] = c.milestone_collection.map((m) => ({
    key: `${m.annexure_code} ${m.milestone_code}`,
    label: `${m.milestone_code} ${m.milestone_name}`,
    sub: several ? label(m.annexure_code) : undefined,
    values: money(m),
  }));
  const soon = [upcoming('7', 'Next 7 days', c.upcoming.next_7_days), upcoming('30', 'Next 30 days', c.upcoming.next_30_days)];
  const overdue: Group[] = c.overdue_summary.map((o) => ({ key: o.age, label: o.age, sub: `${o.count} ${o.count === 1 ? 'invoice' : 'invoices'}`, values: { overdue: o.amount } }));
  const SOON = [
    { ...SERIES.invoiced, key: 'pending', label: 'Invoiced, payment pending' },
    { ...SERIES.expected, key: 'expected', label: 'Expected, not invoiced' },
    { ...SERIES.outstanding, key: 'partly', label: 'Rest of partly paid invoices' },
  ];
  const LATE = [{ key: 'overdue', label: 'Overdue', color: '#b3271e' }];
  return (
    <div className="cols">
      <div>
        <ChartCard title="Invoiced and received by month" first="Month" series={[serie('invoiced'), serie('received')]} groups={byMonth} empty="No invoice or payment in this period.">
          <Columns groups={byMonth} series={[serie('invoiced'), serie('received')]} />
        </ChartCard>
        <ChartCard title="By program" first="Program" series={MONEY} groups={programs} empty="Nothing has been invoiced.">
          <Bars groups={programs} series={MONEY} max={6} />
        </ChartCard>
        <ChartCard title="By Annexure" first="Annexure" series={MONEY} groups={annexures} empty="Nothing has been invoiced.">
          <Bars groups={annexures} series={MONEY} />
        </ChartCard>
        <ChartCard title="Overdue by age" sub="Time since the due date." first="Age" series={LATE} groups={overdue} empty="Nothing is overdue.">
          <Bars groups={overdue} series={LATE} />
        </ChartCard>
      </div>
      <div>
        <ChartCard title="Upcoming receivables" sub="What should come in. The 30 days include the 7 days." first="Period" series={SOON} groups={soon} empty="Nothing is expected in the next 30 days.">
          <Stacks groups={soon} series={SOON} />
        </ChartCard>
        <ChartCard title="Outstanding by course" first="Course" series={[serie('outstanding')]} groups={courses} empty="Nothing is outstanding.">
          <Bars groups={courses} series={[serie('outstanding')]} max={8} />
        </ChartCard>
        {c.centre_wise.some((x) => x.centre_id) ? (
          <ChartCard title="By centre" first="Centre" series={MONEY} groups={centres} empty="Nothing has been invoiced.">
            <Bars groups={centres} series={MONEY} max={6} />
          </ChartCard>
        ) : null}
        <ChartCard title="Collection by milestone" first="Milestone" series={MONEY} groups={milestones} empty="Nothing has been invoiced.">
          <Bars groups={milestones} series={MONEY} max={7} />
        </ChartCard>
      </div>
    </div>
  );
}

interface Paged {
  query: Query;
  page: number;
  onPage: (n: number) => void;
}
const NOTHING = 'Nothing matches these filters.';
const NO_CENTRE = 'Centre not known';
const sumOf = (t: { invoice_amount: string; received: string; outstanding: string } | undefined) => (t ? { invoiced: inr(t.invoice_amount), received: inr(t.received), outstanding: inr(t.outstanding) } : {});
const moneyColumns = <T extends { invoices: number; invoice_amount: string; received: string; outstanding: string }>(): Column<T>[] => [
  { key: 'invoices', label: 'Invoices', num: true, cell: (r) => count(r.invoices) },
  { key: 'invoiced', label: 'Invoiced', num: true, cell: (r) => inr(r.invoice_amount) },
  { key: 'received', label: 'Received', num: true, cell: (r) => inr(r.received) },
  { key: 'outstanding', label: 'Outstanding', num: true, cell: (r) => inr(r.outstanding) },
];

function Batches({ query, page, onPage }: Paged) {
  const list = useLoad<DashBatch[], PageMeta & { totals: { invoice_amount: string; received: string; outstanding: string } }>('/dashboard/batches', { ...query, page });
  return (
    <Ready of={list}>
      {(rows, meta) => (
        <>
          <Table
            caption="Batch-wise financial overview"
            pin
            rows={rows}
            rowKey={(b) => b.batch_id}
            empty={NOTHING}
            total={{ batch: 'Total', ...sumOf(meta?.totals) }}
            columns={[
              { key: 'batch', label: 'Batch', cell: (b) => (<><Link to={`/dashboard/batches/${b.batch_id}`}>{batchText(b)}</Link><small>{listed(b.course_name, b.centre_name)}</small></>) },
              { key: 'program', label: 'Program', cell: (b) => (<>{b.program_name}<small>{b.annexure_name}</small></>) },
              { key: 'students', label: 'Students', num: true, cell: (b) => (<>{count(b.student_quantity)}{b.approved_quantity !== null ? <small>{count(b.approved_quantity)} approved</small> : null}</>) },
              ...moneyColumns<DashBatch>(),
            ]}
          />
          <Pager meta={meta} onPage={onPage} />
        </>
      )}
    </Ready>
  );
}

function Programs({ query }: { query: Query }) {
  const programs = useLoad<DashProgram[]>('/dashboard/programs', query);
  const courses = useLoad<DashCourse[]>('/dashboard/courses', query);
  const centres = useLoad<DashCentre[]>('/dashboard/centres', query);
  return (
    <>
      <Card title="Programs" flush>
        <Ready of={programs}>
          {(rows) => (
            <Table
              caption="Program-wise overview"
              pin
              rows={rows}
              rowKey={(p) => p.program_id}
              empty={NOTHING}
              columns={[
                { key: 'program', label: 'Program', cell: (p) => <b>{p.program_name}</b> },
                { key: 'courses', label: 'Courses', num: true, cell: (p) => count(p.total_courses) },
                { key: 'batches', label: 'Batches', num: true, cell: (p) => count(p.total_batches) },
                { key: 'students', label: 'Students', num: true, cell: (p) => count(p.total_student_quantity) },
                ...moneyColumns<DashProgram>(),
                { key: 'upcoming', label: 'Upcoming', num: true, cell: (p) => inr(p.upcoming_receivables) },
              ]}
            />
          )}
        </Ready>
      </Card>
      <Card title="Courses" flush>
        <Ready of={courses}>
          {(rows) => (
            <Table
              caption="Course-wise overview"
              pin
              rows={rows}
              rowKey={(c) => c.course_id}
              empty={NOTHING}
              columns={[
                { key: 'course', label: 'Course', cell: (c) => (<><b>{c.course_name}</b><small>{c.program_name}</small></>) },
                { key: 'batches', label: 'Batches', num: true, cell: (c) => count(c.total_batches) },
                { key: 'students', label: 'Students', num: true, cell: (c) => count(c.total_student_quantity) },
                ...moneyColumns<DashCourse>(),
              ]}
            />
          )}
        </Ready>
      </Card>
      {centres.data?.some((c) => c.centre_id) ? (
        <Card title="Centres" flush>
          <Table
            caption="Centre-wise overview"
            pin
            rows={centres.data}
            rowKey={(c) => c.centre_id ?? '-'}
            empty={NOTHING}
            columns={[
              { key: 'centre', label: 'Centre', cell: (c) => (<><b>{c.centre_name ?? NO_CENTRE}</b><small>{c.district_name}</small></>) },
              { key: 'courses', label: 'Courses', num: true, cell: (c) => count(c.total_courses) },
              { key: 'batches', label: 'Batches', num: true, cell: (c) => count(c.total_batches) },
              { key: 'students', label: 'Students', num: true, cell: (c) => count(c.total_student_quantity) },
              ...moneyColumns<DashCentre>(),
              { key: 'upcoming', label: 'Upcoming', num: true, cell: (c) => inr(c.upcoming_receivables) },
            ]}
          />
        </Card>
      ) : null}
    </>
  );
}

function Quantities({ query, page, onPage }: Paged) {
  const list = useLoad<DashQuantity[], PageMeta & { columns: { sequence: number; label: string }[] }>('/dashboard/quantities', { ...query, page });
  return (
    <Ready of={list}>
      {(rows, meta) => (
        <>
          <Table
            caption="Student quantities by batch"
            pin
            rows={rows}
            rowKey={(b) => b.batch_id}
            empty={NOTHING}
            columns={[
              { key: 'batch', label: 'Batch', cell: (b) => (<><b>{batchText(b)}</b><small>{listed(b.course_name, b.centre_name)}</small></>) },
              { key: 'program', label: 'Program', cell: (b) => b.program_name },
              { key: 'original', label: 'Original quantity', num: true, cell: (b) => count(b.original_quantity) },
              { key: 'approved', label: 'Approved', num: true, cell: (b) => count(b.approved_quantity) },
              ...(meta?.columns ?? []).map((c): Column<DashQuantity> => ({
                key: `m${c.sequence}`,
                label: c.label,
                num: true,
                cell: (b) => {
                  const m = b.milestones.find((x) => x.sequence === c.sequence);
                  return m ? (
                    <>
                      {count(m.quantity)}
                      <small>
                        {m.invoiced ? 'invoiced' : 'not invoiced'}
                      </small>
                    </>
                  ) : (
                    '–'
                  );
                },
              })),
            ]}
          />
          <Pager meta={meta} onPage={onPage} />
        </>
      )}
    </Ready>
  );
}

const MilestoneTable = ({ rows, caption, empty, inBatch }: { rows: DashMilestone[]; caption: string; empty: string; inBatch?: boolean }) => {
  const can = useCan();
  return (
    <Table
      caption={caption}
      pin
      rows={rows}
      rowKey={(m) => m.milestone_id}
      empty={empty}
      columns={[
        ...(inBatch
          ? []
          : [
              {
                key: 'batch',
                label: 'Batch',
                cell: (m: DashMilestone) => (
                  <>
                    {can('management_dashboard.view_batches') && can('management_dashboard.view') ? <Link to={`/dashboard/batches/${m.batch_id}`}>{batchText(m)}</Link> : <b>{batchText(m)}</b>}
                    <small>{listed(m.course_name, m.centre_name)}</small>
                  </>
                ),
              },
            ]),
        {
          key: 'milestone',
          label: 'Milestone',
          cell: (m) => (
            <>
              {can('invoices.view') ? <Link to={`/invoicing/milestones/${m.milestone_id}`}>{m.milestone_code}</Link> : <b>{m.milestone_code}</b>} {pct(m.percentage)}
              <small>{m.milestone_name}</small>
            </>
          ),
        },
        { key: 'due', label: 'Due date', nowrap: true, cell: (m) => date(m.due_date) },
        { key: 'quantity', label: 'Quantity', num: true, cell: (m) => count(m.invoice_quantity) },
        { key: 'amount', label: 'Amount', num: true, cell: (m) => (<>{inr(m.invoice_amount)}{m.amount_source === 'EXPECTED' ? <small>expected</small> : null}</>) },
        { key: 'received', label: 'Received', num: true, cell: (m) => inr(m.received) },
        { key: 'outstanding', label: 'Outstanding', num: true, cell: (m) => inr(m.outstanding) },
        { key: 'invoice', label: 'Invoice', cell: (m) => (m.invoice_id && can('invoices.view') ? <Link to={`/invoices/${m.invoice_id}`}>{m.invoice_number}</Link> : (m.invoice_number ?? '–')) },
        { key: 'status', label: 'Status', cell: (m) => (<><Badge status={m.status} />{m.not_eligible_reason ? <small>{m.not_eligible_reason}</small> : null}</>) },
      ]}
    />
  );
};

const ORDER: MilestoneStatus[] = ['DUE', 'OVERDUE', 'GENERATED', 'PARTIALLY_PAID', 'PAID', 'UPCOMING', 'NOT_DUE', 'NOT_ELIGIBLE', 'CANCELLED'];
const StatusCounts = ({ counts }: { counts: Partial<Record<MilestoneStatus, number>> | undefined }) => (
  <div className="row-actions dialog-text">
    {ORDER.filter((s) => counts?.[s]).map((s) => (
      <Badge key={s} status={s}>
        {label(s)}: {count(counts![s])}
      </Badge>
    ))}
  </div>
);

function Milestones({ query, page, onPage }: Paged) {
  const list = useLoad<DashMilestone[], PageMeta & { status_counts: Partial<Record<MilestoneStatus, number>> }>('/dashboard/milestones', { ...query, page });
  return (
    <Ready of={list}>
      {(rows, meta) => (
        <>
          <StatusCounts counts={meta?.status_counts} />
          <MilestoneTable rows={rows} caption="Milestone-wise payment overview" empty={NOTHING} />
          <Pager meta={meta} onPage={onPage} />
        </>
      )}
    </Ready>
  );
}

const ReceivableTable = ({ rows, empty }: { rows: Receivable[]; empty: string }) => {
  const can = useCan();
  return (
    <Table
      caption="Upcoming receivables"
      pin
      rows={rows}
      rowKey={(r) => r.milestone_id}
      empty={empty}
      columns={[
        { key: 'batch', label: 'Batch', cell: (r) => (<>{can('management_dashboard.view_batches') && can('management_dashboard.view') ? <Link to={`/dashboard/batches/${r.batch_id}`}>{batchText(r)}</Link> : <b>{batchText(r)}</b>}<small>{r.course_name}</small></>) },
        { key: 'milestone', label: 'Milestone', cell: (r) => (<>{r.milestone_code}<small>{r.milestone_name}</small></>) },
        { key: 'due', label: 'Expected by', nowrap: true, cell: (r) => date(r.expected_due_date) },
        { key: 'quantity', label: 'Students', num: true, cell: (r) => count(r.expected_student_quantity) },
        { key: 'taxable', label: 'Taxable', num: true, cell: (r) => inr(r.expected_invoice_amount) },
        { key: 'gst', label: 'GST', num: true, cell: (r) => inr(r.gst) },
        { key: 'total', label: 'Total', num: true, cell: (r) => inr(r.expected_total_amount) },
        { key: 'expected', label: 'Expected payment', num: true, cell: (r) => <b>{inr(r.expected_payment_amount)}</b> },
        { key: 'category', label: 'Status', cell: (r) => (<><Badge status={r.category} />{r.invoice_number ? <small>{r.invoice_number}</small> : null}</>) },
      ]}
    />
  );
};

function Receivables({ query, days, onDays }: { query: Query; days: '7' | '30'; onDays: (d: '7' | '30') => void }) {
  const list = useLoad<{ from: string; to: string; rows: Receivable[]; totals: ReceivableTotals }>('/dashboard/receivables', { ...query, days });
  return (
    <>
      <div className="row-actions dialog-text" role="group" aria-label="Period">
        {(['7', '30'] as const).map((d) => (
          <button key={d} type="button" className={d === days ? 'btn sm' : 'btn ghost sm'} aria-pressed={d === days} onClick={() => onDays(d)}>
            Next {d} days
          </button>
        ))}
      </div>
      <Ready of={list}>
        {(r) => (
          <>
            <p className="dialog-text muted">
              {date(r.from)} to {date(r.to)}. Each milestone counts once.
            </p>
            <div className="tiles">
              <Tile name="Expected payment" value={inr(r.totals.expected_payment_amount)} note={`${r.totals.count} ${r.totals.count === 1 ? 'milestone' : 'milestones'}`} />
              <Tile name="Expected, not invoiced" value={inr(r.totals.expected_not_invoiced)} />
              <Tile name="Invoiced, payment pending" value={inr(r.totals.invoiced_payment_pending)} />
              <Tile name="Partly paid" value={inr(r.totals.partially_paid)} />
            </div>
            <ReceivableTable rows={r.rows} empty={`Nothing is expected in the next ${days} days.`} />
          </>
        )}
      </Ready>
    </>
  );
}

const SECTIONS = [
  ['due_for_generation', 'Due for invoicing', 'Due, and no invoice yet.'],
  ['overdue', 'Overdue', 'Invoiced, past the due date, not fully paid.'],
  ['payment_pending', 'Payment pending', 'Invoiced, nothing received yet.'],
  ['partially_paid', 'Partly paid', 'Invoiced, part received.'],
  ['fully_paid', 'Fully paid', 'Nothing left to receive.'],
  ['not_eligible', 'Not Eligible', 'No longer counted as receivable.'],
] as const;
function Outstanding({ query }: { query: Query }) {
  const list = useLoad<Record<(typeof SECTIONS)[number][0], Section>>('/dashboard/outstanding', query);
  const [open, setOpen] = useState<(typeof SECTIONS)[number][0]>('due_for_generation');
  return (
    <Ready of={list}>
      {(s) => {
        const at = SECTIONS.find(([k]) => k === open)!;
        return (
          <>
            <Tabs name="Milestones by state" value={open} onChange={setOpen} tabs={SECTIONS.map(([key, name]) => ({ key, label: `${name} (${count(s[key].count)})` }))} />
            <p className="dialog-text">
              {at[2]} Total: <b>{inr(s[open].amount)}</b>
            </p>
            <MilestoneTable rows={s[open].rows} caption={at[1]} empty="None." />
          </>
        );
      }}
    </Ready>
  );
}

/* ── One batch for management (PRD §13.13): everything read-only ───────────────────────────────────────────────────── */
export function DashboardBatch() {
  const { id } = useParams();
  const can = useCan();
  const batch = useLoad<DashBatchDetail>(`/dashboard/batches/${id}`);
  return (
    <Ready of={batch}>
      {(d) => (
        <>
          <PageHead
            title={batchText(d.batch)}
            sub={`${d.batch.course_name}, ${d.batch.program_name}`}
            back={{ to: '/dashboard?tab=batches', label: 'Management dashboard' }}
            actions={
              <>
                <Badge status={d.batch.status} />
                {can('batches.view') ? (
                  <Link className="btn ghost" to={`/batches/${d.batch.id}`}>
                    Open batch
                  </Link>
                ) : null}
              </>
            }
          />
          <div className="tiles">
            <Tile name="Invoiced" value={inr(d.totals.invoice_amount)} note={`${d.totals.invoices} ${d.totals.invoices === 1 ? 'invoice' : 'invoices'}`} />
            <Tile name="Received" value={inr(d.totals.received)} />
            <Tile name="Outstanding" value={inr(d.totals.outstanding)} />
          </div>
          <Card title="Batch">
            <Details
              items={[
                ['Annexure', d.batch.annexure_name],
                d.batch.centre_name ? ['Centre', listed(d.batch.centre_name, d.batch.district_name)] : null,
                ['Start date', date(d.batch.start_date)],
                ['End date', date(d.batch.end_date)],
                ['Original quantity', count(d.batch.original_quantity)],
                ['Approved candidates', count(d.batch.approved_quantity)],
              ]}
            />
          </Card>
          <Card title="Milestones" flush>
            <MilestoneTable rows={d.milestones} caption="Milestones of the batch" empty="No milestones yet." inBatch />
          </Card>
          {d.payments ? (
            <Card title="Payments" flush>
              <PaymentTable rows={d.payments} onChanged={batch.reload} empty="No payment has been recorded." readOnly />
            </Card>
          ) : null}
          {d.quantity_history ? (
            <Card title="Quantity changes" flush>
              <QuantityHistory rows={d.quantity_history} withCode />
            </Card>
          ) : null}
        </>
      )}
    </Ready>
  );
}

/* ── Invoicing dashboard (PRD §8.1): the working view ──────────────────────────────────────────────────────────────── */
export function InvoicingDashboardPage() {
  const can = useCan();
  const filters = useFilters(['program_id', 'course_id', 'centre_id', 'annexure_type_id']);
  const board = useLoad<InvoicingDashboard>('/invoicing/dashboard', filters.values);
  const grid = (status: MilestoneStatus) => (can('invoices.view') ? `/invoicing/batches?milestone_status=${status}` : undefined);
  return (
    <>
      <PageHead title="Invoicing Dashboard" sub="What to invoice now, what is open and what is coming up." />
      <FilterBar filters={filters} show={['program_id', 'course_id', 'centre_id', 'annexure_type_id']} />
      <Ready of={board}>
        {(b) => (
          <>
            <div className="tiles">
              <Tile name="Due for invoicing" value={count(b.status_counts.DUE ?? 0)} bad={!!b.status_counts.DUE} note="milestones" to={grid('DUE')} />
              <Tile name="Invoiced" value={inr(b.invoice_amount)} note={`${count(b.invoices)} ${b.invoices === 1 ? 'invoice' : 'invoices'}`} to={can('invoices.view') ? '/invoices' : undefined} />
              <Tile name="Received" value={inr(b.received)} to={can('payments.view_history') ? '/payments' : undefined} />
              <Tile name="Outstanding" value={inr(b.outstanding)} />
              <Tile name="Overdue" value={inr(b.overdue_amount)} bad={Number(b.overdue_amount) > 0} to={can('invoices.view') ? '/invoices?payment_status=OVERDUE' : undefined} />
            </div>
            <Card title="Milestones by status">
              {Object.values(b.status_counts).some(Boolean) ? <StatusCounts counts={b.status_counts} /> : <p className="muted">No approved batch has milestones yet.</p>}
            </Card>
            <Card title="Due for invoicing" sub="Open one to see what it still needs." flush>
              <MilestoneTable rows={b.due_for_generation} caption="Due for invoicing" empty="Nothing is due for invoicing." />
            </Card>
            <Card title="Coming up" flush>
              <ReceivableTable rows={b.upcoming} empty="Nothing is coming up." />
            </Card>
          </>
        )}
      </Ready>
    </>
  );
}
