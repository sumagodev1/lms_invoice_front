import { useState, type ReactNode } from 'react';
import { inr, inrShort } from '../format';
import { Table } from './table';
import { Card } from './ui';

/*
 * The dashboard charts, drawn with plain elements. A colour always means the same thing on every chart, and the four pass
 * the checks for colour-blind readers and contrast on white. Every bar shows its amount; hover or focus shows the exact
 * figures of its group, and every chart can be read as a table. Bar lengths are the only place an amount becomes a number.
 */
export const SERIES = {
  invoiced: { label: 'Invoiced', color: '#1d5fa0' },
  received: { label: 'Received', color: '#1a9a72' },
  outstanding: { label: 'Outstanding', color: '#c98500' },
  expected: { label: 'Expected, not invoiced', color: '#b06ad0' },
} as const;
export interface Serie {
  key: string;
  label: string;
  color: string;
}
export interface Group {
  key: string;
  label: string;
  sub?: string;
  values: Record<string, string>;
  note?: string;
}

interface CardProps {
  title: string;
  sub?: string;
  series: Serie[];
  groups: Group[];
  empty: string;
  children: ReactNode;
  first?: string;
}
export function ChartCard({ title, sub, series, groups, empty, children, first = 'Name' }: CardProps) {
  const [table, setTable] = useState(false);
  const any = groups.some((g) => series.some((s) => Number(g.values[s.key] ?? 0) !== 0));
  return (
    <Card
      title={title}
      sub={sub}
      actions={
        any ? (
          <button type="button" className="link-btn small" aria-pressed={table} onClick={() => setTable(!table)}>
            {table ? 'Show chart' : 'Show table'}
          </button>
        ) : null
      }
    >
      {!any ? (
        <div className="empty small">{empty}</div>
      ) : table ? (
        <Table
          caption={title}
          rows={groups}
          rowKey={(g) => g.key}
          empty={empty}
          columns={[
            { key: 'label', label: first, cell: (g) => (g.sub ? `${g.label} (${g.sub})` : g.label) },
            ...series.map((s) => ({ key: s.key, label: s.label, num: true, cell: (g: Group) => inr(g.values[s.key]) })),
          ]}
        />
      ) : (
        <>
          {series.length > 1 ? (
            <ul className="legend">
              {series.map((s) => (
                <li key={s.key}>
                  <span style={{ background: s.color }} /> {s.label}
                </li>
              ))}
            </ul>
          ) : null}
          {children}
        </>
      )}
    </Card>
  );
}

const Tip = ({ g, series }: { g: Group; series: Serie[] }) => (
  <span className="tip" aria-hidden="true">
    <b>{g.label}</b>
    {series.map((s) => (
      <span key={s.key}>
        <i style={{ background: s.color }} /> <strong>{inr(g.values[s.key] ?? '0.00')}</strong> {s.label}
      </span>
    ))}
    {g.note ? <em>{g.note}</em> : null}
  </span>
);
const speak = (g: Group, series: Serie[]) => `${g.label}: ${series.map((s) => `${s.label} ${inr(g.values[s.key] ?? '0.00')}`).join(', ')}`;
const largest = (groups: Group[], series: Serie[]) => Math.max(1, ...groups.flatMap((g) => series.map((s) => Number(g.values[s.key] ?? 0))));

const BarName = ({ g }: { g: Group }) => (
  <span className="bar-name">
    {g.label}
    {g.sub ? <small>{g.sub}</small> : null}
  </span>
);

/* Amounts by name: one thin bar per series. The first `max` names, with the rest one click away. */
export function Bars({ groups, series, max = 8 }: { groups: Group[]; series: Serie[]; max?: number }) {
  const [all, setAll] = useState(false);
  const top = largest(groups, series);
  const shown = all ? groups : groups.slice(0, max);
  return (
    <>
      <div className="bars">
        {shown.map((g) => (
          <div key={g.key} className="bar-group" tabIndex={0} role="img" aria-label={speak(g, series)}>
            <BarName g={g} />
            <span className="bar-set">
              {series.map((s) => {
                const n = Number(g.values[s.key] ?? 0);
                return (
                  <span key={s.key} className="bar-line">
                    <span className="bar" style={{ width: `${(Math.max(0, n) / top) * 78}%`, background: s.color }} />
                    <span className="bar-value">{inrShort(n)}</span>
                  </span>
                );
              })}
            </span>
            <Tip g={g} series={series} />
          </div>
        ))}
      </div>
      {groups.length > max ? (
        <button type="button" className="link-btn small" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${groups.length}`}
        </button>
      ) : null}
    </>
  );
}

/* Round axis steps: 1, 2, 5 or 10 times a power of ten, at most five of them. */
export function ticks(max: number): number[] {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
  const step = [1, 2, 5, 10].map((x) => x * power).find((x) => x >= rough) ?? rough;
  const out = [0];
  while (out[out.length - 1]! < max) out.push(out[out.length - 1]! + step);
  return out;
}

/* Amounts by month. */
export function Columns({ groups, series }: { groups: Group[]; series: Serie[] }) {
  const scale = ticks(largest(groups, series));
  const top = scale[scale.length - 1]!;
  return (
    <div className="columns">
      <div className="col-axis" aria-hidden="true">
        {scale.map((t) => (
          <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>
            {inrShort(t)}
          </span>
        ))}
      </div>
      <div className="col-scroll">
        <div className="col-plot" style={{ minWidth: groups.length * 64 }}>
          <div className="col-lines" aria-hidden="true">
            {scale.map((t) => (
              <i key={t} style={{ bottom: `${(t / top) * 100}%` }} />
            ))}
          </div>
          {groups.map((g) => (
            <div key={g.key} className="col-group" tabIndex={0} role="img" aria-label={speak(g, series)}>
              <div className="col-set">
                {series.map((s) => (
                  <span key={s.key} className="col" style={{ height: `${(Math.max(0, Number(g.values[s.key] ?? 0)) / top) * 100}%`, background: s.color }} />
                ))}
              </div>
              <span className="col-name">{g.label}</span>
              <Tip g={g} series={series} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* One whole split into parts: one line per group, all on the same scale. */
export function Stacks({ groups, series }: { groups: Group[]; series: Serie[] }) {
  const sum = (g: Group) => series.reduce((n, s) => n + Number(g.values[s.key] ?? 0), 0);
  const top = Math.max(1, ...groups.map(sum));
  return (
    <div className="bars">
      {groups.map((g) => (
        <div key={g.key} className="bar-group" tabIndex={0} role="img" aria-label={speak(g, series)}>
          <BarName g={g} />
          <span className="bar-line">
            <span className="stack" style={{ width: `${(sum(g) / top) * 78}%` }}>
              {series.map((s) => {
                const n = Number(g.values[s.key] ?? 0);
                return n > 0 ? <i key={s.key} style={{ flexGrow: n, background: s.color }} /> : null;
              })}
            </span>
            <span className="bar-value">{inrShort(sum(g))}</span>
          </span>
          <Tip g={g} series={series} />
        </div>
      ))}
    </div>
  );
}
