import { useEffect, useId, useRef, useState } from 'react';
import { batchText, listed } from '../format';
import { useLoad, useSettled } from '../hooks';
import { useCan } from '../session';
import type { AnnexureType, BatchListRow, Centre, Course, MilestoneConfig, Program } from '../types';
import type { Option } from './form';
import type { Filters } from './table';

export type FilterKey = 'search' | 'from' | 'to' | 'program_id' | 'course_id' | 'centre_id' | 'batch_id' | 'annexure_type_id' | 'milestone_code';

/* Two centres of one name are told apart by their district. */
const centreLabel = (c: Centre, all: Centre[]) => (all.some((x) => x !== c && x.name === c.name) ? listed(c.name, c.district_name ?? c.code) : c.name);

/*
 * One row of filters above a list or a dashboard: the ones it is given, in this order. Course follows the program, batch the
 * course and the centre. Extra choices (a status) come after them.
 */
export function FilterBar<K extends string>({ filters, show, extra = [], searchLabel = 'Search', dateLabel }: {
  filters: Filters<K>;
  show: FilterKey[];
  extra?: { key: string; label: string; options: Option[]; all?: string }[];
  searchLabel?: string;
  dateLabel?: string;
}) {
  const can = useCan();
  const v = filters.values as Record<string, string>;
  const set = (change: Record<string, string>) => filters.set(change as never);
  const has = (k: FilterKey) => show.includes(k);
  const masters = can('masters.view', 'batches.view', 'financial_config.view');
  const programs = useLoad<Program[]>(has('program_id') && masters ? '/programs' : null);
  const courses = useLoad<Course[]>(has('course_id') && masters ? '/courses' : null, { program_id: v.program_id });
  const centres = useLoad<Centre[]>(has('centre_id') && can('masters.view', 'batches.view', 'financial_config.view', 'invoices.view', 'payments.view', 'reports.view', 'management_dashboard.view') ? '/centres' : null);
  const annexures = useLoad<AnnexureType[]>(has('annexure_type_id') && can('annexure_config.view', 'batches.view', 'financial_config.view', 'milestone_config.view') ? '/annexure-types' : null);
  const batches = useLoad<BatchListRow[]>(has('batch_id') && can('batches.view') ? '/batches' : null, { program_id: v.program_id, course_id: v.course_id, centre_id: v.centre_id, annexure_type_id: v.annexure_type_id, limit: 200 });
  const sets = useLoad<MilestoneConfig[]>(has('milestone_code') && can('milestone_config.view', 'financial_config.view') ? '/milestone-configs' : null);
  const codes = [...new Set((sets.data ?? []).flatMap((s) => s.items.map((i) => i.code)))].sort();
  return (
    <div className="filters" role="search">
      {has('from') ? (
        <>
          <DateBox label={dateLabel ? `${dateLabel} from` : 'From'} value={v.from ?? ''} onChange={(x) => set({ from: x })} max={v.to} />
          <DateBox label="To" value={v.to ?? ''} onChange={(x) => set({ to: x })} min={v.from} />
        </>
      ) : null}
      {has('search') ? <SearchBox label={searchLabel} value={v.search ?? ''} onChange={(x) => set({ search: x })} /> : null}
      {has('program_id') && masters ? (
        <Pick label="Program" all="All programs" value={v.program_id ?? ''} onChange={(x) => set({ program_id: x, ...(has('course_id') ? { course_id: '' } : {}), ...(has('batch_id') ? { batch_id: '' } : {}) })} options={(programs.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
      ) : null}
      {has('course_id') && masters ? (
        <Pick label="Course" all="All courses" value={v.course_id ?? ''} onChange={(x) => set({ course_id: x, ...(has('batch_id') ? { batch_id: '' } : {}) })} options={(courses.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
      ) : null}
      {centres.data?.length ? (
        <Pick label="Centre" all="All centres" value={v.centre_id ?? ''} onChange={(x) => set({ centre_id: x, ...(has('batch_id') ? { batch_id: '' } : {}) })} options={centres.data.map((c) => ({ value: c.id, label: centreLabel(c, centres.data!) }))} />
      ) : null}
      {has('batch_id') && can('batches.view') ? (
        <Pick label="Batch" all="All batches" value={v.batch_id ?? ''} onChange={(x) => set({ batch_id: x })} options={(batches.data ?? []).map((b) => ({ value: b.id, label: batchText(b) }))} />
      ) : null}
      {has('annexure_type_id') && annexures.data ? (
        <Pick label="Annexure" all="All Annexures" value={v.annexure_type_id ?? ''} onChange={(x) => set({ annexure_type_id: x })} options={annexures.data.map((a) => ({ value: a.id, label: a.name }))} />
      ) : null}
      {has('milestone_code') ? (
        codes.length ? (
          <Pick label="Milestone" all="All milestones" value={v.milestone_code ?? ''} onChange={(x) => set({ milestone_code: x })} options={codes.map((c) => ({ value: c, label: c }))} />
        ) : (
          <SearchBox label="Milestone code" value={v.milestone_code ?? ''} onChange={(x) => set({ milestone_code: x.toUpperCase() })} short />
        )
      ) : null}
      {extra.map((e) => (
        <Pick key={e.key} label={e.label} all={e.all ?? 'All'} value={v[e.key] ?? ''} onChange={(x) => set({ [e.key]: x })} options={e.options} />
      ))}
      {filters.active ? (
        <button type="button" className="btn ghost sm clear" onClick={filters.clear}>
          Clear filters
        </button>
      ) : null}
    </div>
  );
}

export function Pick({ label, all, value, onChange, options }: { label: string; all?: string; value: string; onChange: (v: string) => void; options: Option[] }) {
  const id = useId();
  return (
    <div className="filter">
      <label htmlFor={id}>{label}</label>
      <select id={id} className={value ? 'inp on' : 'inp'} value={value} onChange={(e) => onChange(e.target.value)}>
        {all ? <option value="">{all}</option> : null}
        {value && !options.some((o) => o.value === value) ? <option value={value}>…</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function DateBox({ label, value, onChange, min, max }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string }) {
  const id = useId();
  return (
    <div className="filter date">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="date" className={value ? 'inp on' : 'inp'} value={value} min={min || undefined} max={max || undefined} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/* Searches a moment after the last key, so typing does not ask the server for every letter. */
function SearchBox({ label, value, onChange, short }: { label: string; value: string; onChange: (v: string) => void; short?: boolean }) {
  const id = useId();
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const settled = useSettled(text);
  useEffect(() => {
    if (settled.trim() === sent.current) return;
    sent.current = settled.trim();
    onChange(sent.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  /* Changed elsewhere: Back, or Clear filters. */
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setText(value);
  }, [value]);
  return (
    <div className={short ? 'filter short' : 'filter search'}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="search" className={value ? 'inp on' : 'inp'} value={text} maxLength={100} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}
