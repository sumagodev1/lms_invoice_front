import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api } from '../api';
import { FilterBar } from '../components/filters';
import { CheckField, ConfirmDialog, FormDialog, orNull, SelectField, TextField, useForm, whole } from '../components/form';
import { Table } from '../components/table';
import { Icon, OnOff, PageHead, Ready, useToast } from '../components/ui';
import { count, duration, label } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { Centre, Course, Program } from '../types';

const ACTIVE = { key: 'is_active', label: 'Status', all: 'All', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Switched off' }] };
const MasterTabs = () => (
  <nav className="tabs" aria-label="Masters">
    <NavLink to="/masters/programs">Programs</NavLink>
    <NavLink to="/masters/courses">Courses</NavLink>
    <NavLink to="/masters/centres">Centres</NavLink>
  </nav>
);

type Dialog<T> = { is: 'edit'; row: T | null } | { is: 'delete'; row: T };

/* ── Programs ──────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function ProgramsPage() {
  const can = useCan();
  const toast = useToast();
  const filters = useFilters(['search', 'is_active']);
  const list = useLoad<Program[]>('/programs', filters.values);
  const [dialog, setDialog] = useState<Dialog<Program> | null>(null);
  const done = (m: string) => {
    toast(m);
    list.reload();
  };
  return (
    <>
      <PageHead title="Programs, Courses and Centres" actions={can('masters.create') ? <AddButton onClick={() => setDialog({ is: 'edit', row: null })}>Add program</AddButton> : null} />
      <MasterTabs />
      <FilterBar filters={filters} show={['search']} searchLabel="Search program" extra={[ACTIVE]} />
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Programs"
            rows={rows}
            rowKey={(p) => p.id}
            empty={filters.active ? 'No program matches.' : 'There are no programs yet.'}
            columns={[
              { key: 'name', label: 'Program', cell: (p) => (<><b>{p.name}</b><small>{p.description}</small></>) },
              { key: 'code', label: 'Code', cell: (p) => p.code ?? '–' },
              { key: 'courses', label: 'Courses', num: true, cell: (p) => count(p.courses) },
              { key: 'batches', label: 'Batches', num: true, cell: (p) => count(p.batches) },
              { key: 'source', label: 'Source', cell: (p) => (p.source === 'API' ? 'API' : 'By hand') },
              { key: 'status', label: 'Status', cell: (p) => <OnOff on={p.is_active} /> },
              { key: 'act', label: 'Actions', cell: (p) => <RowActions onEdit={() => setDialog({ is: 'edit', row: p })} onDelete={p.courses || p.batches ? undefined : () => setDialog({ is: 'delete', row: p })} /> },
            ]}
          />
        )}
      </Ready>
      {dialog?.is === 'edit' ? <ProgramDialog row={dialog.row} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.is === 'delete' ? (
        <ConfirmDialog title={`Delete ${dialog.row.name}?`} yes="Delete program" danger onClose={() => setDialog(null)} save={async () => done((await api.del(`/programs/${dialog.row.id}`)).message)}>
          <p>No course or batch uses it.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

const AddButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <button type="button" className="btn" onClick={onClick}>
    <Icon name="plus" size={16} /> {children}
  </button>
);
function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete?: () => void }) {
  const can = useCan();
  if (!can('masters.edit') && !(onDelete && can('masters.delete'))) return <>–</>;
  return (
    <div className="row-actions">
      {can('masters.edit') ? (
        <button type="button" className="btn ghost sm" onClick={onEdit}>
          Edit
        </button>
      ) : null}
      {onDelete && can('masters.delete') ? (
        <button type="button" className="btn danger sm" onClick={onDelete}>
          Delete
        </button>
      ) : null}
    </div>
  );
}

function ProgramDialog({ row, onClose, onDone }: { row: Program | null; onClose: () => void; onDone: (m: string) => void }) {
  const form = useForm({ name: row?.name ?? '', code: row?.code ?? '', description: row?.description ?? '', is_active: row?.is_active ?? true });
  const v = form.values;
  return (
    <FormDialog
      title={row ? `Edit ${row.name}` : 'Add program'}
      form={form}
      onClose={onClose}
      save={async () => {
        const body = { name: v.name, code: orNull(v.code), description: orNull(v.description), is_active: v.is_active };
        onDone((row ? await api.patch(`/programs/${row.id}`, body) : await api.post('/programs', body)).message);
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="name" label="Program name" required maxLength={200} />
        <TextField form={form} name="code" label="Code" maxLength={40} />
        <TextField form={form} name="description" label="Description" wide rows={3} maxLength={1000} />
        <CheckField form={form} name="is_active" label="Active" hint="A program that is switched off cannot be chosen for new batches." />
      </div>
    </FormDialog>
  );
}

/* ── Courses ───────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function CoursesPage() {
  const can = useCan();
  const toast = useToast();
  const filters = useFilters(['search', 'program_id', 'is_active']);
  const list = useLoad<Course[]>('/courses', filters.values);
  const [dialog, setDialog] = useState<Dialog<Course> | null>(null);
  const done = (m: string) => {
    toast(m);
    list.reload();
  };
  return (
    <>
      <PageHead title="Programs, Courses and Centres" actions={can('masters.create') ? <AddButton onClick={() => setDialog({ is: 'edit', row: null })}>Add course</AddButton> : null} />
      <MasterTabs />
      <FilterBar filters={filters} show={['search', 'program_id']} searchLabel="Search course" extra={[ACTIVE]} />
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Courses"
            rows={rows}
            rowKey={(c) => c.id}
            empty={filters.active ? 'No course matches.' : 'There are no courses yet.'}
            columns={[
              { key: 'name', label: 'Course', cell: (c) => (<><b>{c.name}</b><small>{c.program_name}</small></>) },
              { key: 'code', label: 'Code', cell: (c) => c.code ?? '–' },
              { key: 'category', label: 'Category / eligibility', cell: (c) => c.category ?? '–' },
              { key: 'duration', label: 'Duration', nowrap: true, cell: (c) => duration(c.duration_value, c.duration_unit) },
              { key: 'batches', label: 'Batches', num: true, cell: (c) => count(c.batches) },
              { key: 'fees', label: 'Fee versions', num: true, cell: (c) => count(c.financial_configs) },
              { key: 'status', label: 'Status', cell: (c) => <OnOff on={c.is_active} /> },
              { key: 'act', label: 'Actions', cell: (c) => <RowActions onEdit={() => setDialog({ is: 'edit', row: c })} onDelete={c.batches || c.financial_configs ? undefined : () => setDialog({ is: 'delete', row: c })} /> },
            ]}
          />
        )}
      </Ready>
      {dialog?.is === 'edit' ? <CourseDialog row={dialog.row} programId={filters.values.program_id} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.is === 'delete' ? (
        <ConfirmDialog title={`Delete ${dialog.row.name}?`} yes="Delete course" danger onClose={() => setDialog(null)} save={async () => done((await api.del(`/courses/${dialog.row.id}`)).message)}>
          <p>No batch or fee uses it.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function CourseDialog({ row, programId, onClose, onDone }: { row: Course | null; programId: string; onClose: () => void; onDone: (m: string) => void }) {
  const programs = useLoad<Program[]>('/programs');
  const form = useForm({
    program_id: row?.program_id ?? programId,
    name: row?.name ?? '',
    code: row?.code ?? '',
    category: row?.category ?? '',
    duration_value: row?.duration_value ? String(row.duration_value) : '',
    duration_unit: row?.duration_unit ?? '',
    sac_code: row?.sac_code ?? '',
    is_active: row?.is_active ?? true,
  });
  const v = form.values;
  return (
    <FormDialog
      title={row ? `Edit ${row.name}` : 'Add course'}
      form={form}
      size="wide"
      onClose={onClose}
      save={async () => {
        const body = {
          program_id: v.program_id || undefined,
          name: v.name,
          code: orNull(v.code),
          category: orNull(v.category),
          duration_value: whole(v.duration_value),
          duration_unit: v.duration_unit || null,
          sac_code: orNull(v.sac_code),
          is_active: v.is_active,
        };
        onDone((row ? await api.patch(`/courses/${row.id}`, body) : await api.post('/courses', body)).message);
      }}
    >
      <div className="form-grid">
        <SelectField form={form} name="program_id" label="Program" required empty="Choose a program" options={(programs.data ?? []).filter((p) => p.is_active || p.id === v.program_id).map((p) => ({ value: p.id, label: p.name }))} />
        <TextField form={form} name="name" label="Course name" required maxLength={300} />
        <TextField form={form} name="code" label="Course code" maxLength={40} />
        <TextField form={form} name="category" label="Category / eligibility" maxLength={300} />
        <TextField form={form} name="duration_value" label="Duration" inputMode="numeric" maxLength={4} />
        <SelectField form={form} name="duration_unit" label="Duration unit" empty="Choose" options={['DAYS', 'WEEKS', 'MONTHS'].map((value) => ({ value, label: label(value) }))} />
        <TextField form={form} name="sac_code" label="SAC code" inputMode="numeric" maxLength={6} hint="Only when it differs from the SAC code in the settings. Printed on this course's tax invoices." />
        <CheckField form={form} name="is_active" label="Active" hint="A course that is switched off cannot be chosen for new batches." />
      </div>
    </FormDialog>
  );
}

/* ── Centres ───────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function CentresPage() {
  const can = useCan();
  const toast = useToast();
  const filters = useFilters(['search', 'is_active']);
  const list = useLoad<Centre[]>('/centres', filters.values);
  const [dialog, setDialog] = useState<Dialog<Centre> | null>(null);
  const done = (m: string) => {
    toast(m);
    list.reload();
  };
  return (
    <>
      <PageHead
        title="Programs, Courses and Centres"
        sub="A centre that comes with a started course is added by itself and keeps the name it has there. Fees and Annexures go by the course, not by the centre."
        actions={can('masters.create') ? <AddButton onClick={() => setDialog({ is: 'edit', row: null })}>Add centre</AddButton> : null}
      />
      <MasterTabs />
      <FilterBar filters={filters} show={['search']} searchLabel="Search centre or district" extra={[ACTIVE]} />
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Centres"
            rows={rows}
            rowKey={(c) => c.id}
            empty={filters.active ? 'No centre matches.' : 'There are no centres yet. They come with the started courses, or are added here.'}
            columns={[
              { key: 'name', label: 'Centre', cell: (c) => <b>{c.name}</b> },
              { key: 'code', label: 'Code', cell: (c) => c.code ?? '–' },
              { key: 'district', label: 'District', cell: (c) => c.district_name ?? '–' },
              { key: 'batches', label: 'Batches', num: true, cell: (c) => count(c.batches) },
              { key: 'source', label: 'Source', cell: (c) => (c.source === 'API' ? 'API' : 'By hand') },
              { key: 'status', label: 'Status', cell: (c) => <OnOff on={c.is_active} /> },
              { key: 'act', label: 'Actions', cell: (c) => <RowActions onEdit={() => setDialog({ is: 'edit', row: c })} onDelete={c.batches ? undefined : () => setDialog({ is: 'delete', row: c })} /> },
            ]}
          />
        )}
      </Ready>
      {dialog?.is === 'edit' ? <CentreDialog row={dialog.row} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.is === 'delete' ? (
        <ConfirmDialog title={`Delete ${dialog.row.name}?`} yes="Delete centre" danger onClose={() => setDialog(null)} save={async () => done((await api.del(`/centres/${dialog.row.id}`)).message)}>
          <p>No batch is held there.{dialog.row.source === 'API' ? ' It comes back when the other system sends it again.' : ''}</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function CentreDialog({ row, onClose, onDone }: { row: Centre | null; onClose: () => void; onDone: (m: string) => void }) {
  const form = useForm({ name: row?.name ?? '', code: row?.code ?? '', district_name: row?.district_name ?? '', is_active: row?.is_active ?? true });
  const v = form.values;
  const there = row?.source === 'API';
  return (
    <FormDialog
      title={row ? `Edit ${row.name}` : 'Add centre'}
      form={form}
      onClose={onClose}
      save={async () => {
        const body = { ...(there ? {} : { name: v.name, code: orNull(v.code), district_name: orNull(v.district_name) }), is_active: v.is_active };
        onDone((row ? await api.patch(`/centres/${row.id}`, body) : await api.post('/centres', body)).message);
      }}
    >
      {there ? <p className="dialog-text">This centre comes from the other system. Its name, code and district are changed there.</p> : null}
      <div className="form-grid">
        <TextField form={form} name="name" label="Centre name" required maxLength={200} disabled={there} />
        <TextField form={form} name="code" label="Code" maxLength={40} disabled={there} hint={there ? undefined : 'The code it has in the other system, so that both are known as one.'} />
        <TextField form={form} name="district_name" label="District" maxLength={200} disabled={there} />
        <CheckField form={form} name="is_active" label="Active" hint="A centre that is switched off cannot be chosen for a batch entered by hand." />
      </div>
    </FormDialog>
  );
}
