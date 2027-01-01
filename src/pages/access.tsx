import { useState } from 'react';
import { api } from '../api';
import { FilterBar } from '../components/filters';
import { CheckField, ConfirmDialog, FormDialog, SelectField, TextField, useForm } from '../components/form';
import { historyColumns } from '../components/history';
import { Pager, Table } from '../components/table';
import { Icon, OnOff, PageHead, Ready, useToast } from '../components/ui';
import { count, dateTime, label } from '../format';
import { useFilters, useLoad } from '../hooks';
import { useCan, useSession } from '../session';
import type { AuditRow, PermissionModule, Role, User } from '../types';
import { PasswordField } from './account';

/* ── Users (PRD §3) ────────────────────────────────────────────────────────────────────────────────────────────────── */
type UserDialogs = { is: 'edit'; row: User | null } | { is: 'delete'; row: User };
export function UsersPage() {
  const can = useCan();
  const { user: me } = useSession();
  const toast = useToast();
  const filters = useFilters(['search', 'role_id', 'is_active']);
  const list = useLoad<User[]>('/users', { ...filters.values, page: filters.page });
  const roles = useLoad<Role[]>('/roles');
  const [dialog, setDialog] = useState<UserDialogs | null>(null);
  const close = () => setDialog(null);
  const done = (m: string) => {
    toast(m);
    list.reload();
  };
  /* Only a Super Admin changes a Super Admin, and nobody changes their own access (the server checks both). */
  const mayTouch = (u: User) => !!me && (me.role.is_super || !u.role_is_super);
  return (
    <>
      <PageHead
        title="Users"
        sub="Who can sign in, with which role."
        actions={
          can('users_roles.create') ? (
            <button type="button" className="btn" onClick={() => setDialog({ is: 'edit', row: null })}>
              <Icon name="plus" size={16} /> Add user
            </button>
          ) : null
        }
      />
      <FilterBar
        filters={filters}
        show={['search']}
        searchLabel="Search name or email"
        extra={[
          { key: 'role_id', label: 'Role', all: 'All roles', options: (roles.data ?? []).map((r) => ({ value: r.id, label: r.name })) },
          { key: 'is_active', label: 'Status', all: 'All', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Switched off' }] },
        ]}
      />
      <Ready of={list}>
        {(rows, meta) => (
          <>
            <Table
              caption="Users"
              rows={rows}
              rowKey={(u) => u.id}
              dim={(u) => !u.is_active}
              empty="No user matches."
              columns={[
                { key: 'name', label: 'User', cell: (u) => (<><b>{u.name}</b>{u.id === me?.id ? ' (you)' : ''}<small>{u.email}</small></>) },
                { key: 'role', label: 'Role', cell: (u) => u.role_name },
                { key: 'last', label: 'Last sign-in', nowrap: true, cell: (u) => dateTime(u.last_login_at) },
                { key: 'status', label: 'Status', cell: (u) => <OnOff on={u.is_active} /> },
                {
                  key: 'act',
                  label: 'Actions',
                  cell: (u) =>
                    mayTouch(u) && can('users_roles.edit', 'users_roles.delete') ? (
                      <div className="row-actions">
                        {can('users_roles.edit') ? (
                          <button type="button" className="btn ghost sm" onClick={() => setDialog({ is: 'edit', row: u })}>
                            Edit
                          </button>
                        ) : null}
                        {can('users_roles.delete') && u.id !== me?.id ? (
                          <button type="button" className="btn danger sm" onClick={() => setDialog({ is: 'delete', row: u })}>
                            Delete
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      '–'
                    ),
                },
              ]}
            />
            <Pager meta={meta} onPage={filters.setPage} />
          </>
        )}
      </Ready>
      {dialog?.is === 'edit' ? <UserDialog row={dialog.row} roles={roles.data ?? []} onClose={close} onDone={done} /> : null}
      {dialog?.is === 'delete' ? (
        <ConfirmDialog title={`Delete ${dialog.row.name}?`} yes="Delete user" danger onClose={close} save={async () => done((await api.del(`/users/${dialog.row.id}`)).message)}>
          <p>They can no longer sign in. Their name stays in the history of what they did.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function UserDialog({ row, roles, onClose, onDone }: { row: User | null; roles: Role[]; onClose: () => void; onDone: (m: string) => void }) {
  const { user: me } = useSession();
  const own = row?.id === me?.id;
  const form = useForm({ name: row?.name ?? '', email: row?.email ?? '', role_id: row?.role_id ?? '', password: '', is_active: row?.is_active ?? true });
  const v = form.values;
  return (
    <FormDialog
      title={row ? `Edit ${row.name}` : 'Add user'}
      form={form}
      onClose={onClose}
      save={async () => {
        if (!row) {
          onDone((await api.post('/users', { name: v.name, email: v.email, role_id: v.role_id || undefined, password: v.password, is_active: v.is_active })).message);
          return;
        }
        const body = {
          name: v.name,
          email: v.email,
          ...(own ? {} : { role_id: v.role_id, is_active: v.is_active }),
          ...(v.password ? { password: v.password } : {}),
        };
        onDone((await api.patch(`/users/${row.id}`, body)).message);
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="name" label="Name" required maxLength={120} />
        <TextField form={form} name="email" label="Email" type="email" required maxLength={200} />
        <SelectField
          form={form}
          name="role_id"
          label="Role"
          required
          empty="Choose a role"
          disabled={own}
          hint={own ? 'Nobody changes their own role.' : undefined}
          options={roles.filter((r) => (r.is_active || r.id === v.role_id) && (!r.is_super || me?.role.is_super)).map((r) => ({ value: r.id, label: r.name }))}
        />
        {own ? null : <PasswordField form={form} name="password" label={row ? 'New password' : 'Password'} required={!row} autoComplete="new-password" hint={row ? 'Empty: the password stays. A new one ends their sessions.' : 'At least 10 characters, with letters and digits.'} />}
        {own ? null : <CheckField form={form} name="is_active" label="Active" hint="Switched off, they cannot sign in." />}
      </div>
    </FormDialog>
  );
}

function PermissionList({ on, toggle, disabled, setAll }: { on: (p: string) => boolean; toggle: (p: string) => void; disabled?: boolean; setAll?: (keys: string[], value: boolean) => void }) {
  const { user: me } = useSession();
  const modules = useLoad<PermissionModule[]>('/permissions');
  /* Nobody but a Super Admin passes on a permission they do not have. */
  const mine = (p: string) => !!me && (me.role.is_super || (me.permissions as string[]).includes(p));
  return (
    <Ready of={modules}>
      {(list) => (
        <>
          {list.map((m) => {
            const keys = m.actions.map((a) => `${m.key}.${a.key}`);
            const free = keys.filter(mine);
            const all = free.length > 0 && free.every(on);
            return (
              <section key={m.key} className="perm-module" aria-label={m.label}>
                <header>
                  <span>{m.label}</span>
                  {setAll && !disabled && free.length ? (
                    <button type="button" className="link-btn small" onClick={() => setAll(free, !all)}>
                      {all ? 'None' : 'All'}
                    </button>
                  ) : null}
                </header>
                <div className="checks">
                  {m.actions.map((a) => {
                    const p = `${m.key}.${a.key}`;
                    return (
                      <label key={p}>
                        <input type="checkbox" checked={on(p)} disabled={disabled || !mine(p)} onChange={() => toggle(p)} />
                        <span>{a.label}</span>
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </>
      )}
    </Ready>
  );
}

/* ── Roles ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */
export function RolesPage() {
  const can = useCan();
  const { user: me } = useSession();
  const toast = useToast();
  const list = useLoad<Role[]>('/roles');
  const [dialog, setDialog] = useState<{ is: 'edit'; row: Role | null; copy?: Role } | { is: 'delete'; row: Role } | null>(null);
  const close = () => setDialog(null);
  const done = (m: string) => {
    toast(m);
    list.reload();
  };
  return (
    <>
      <PageHead
        title="Roles"
        sub="What each role may see and do. The server checks every request against them."
        actions={
          can('users_roles.create') ? (
            <button type="button" className="btn" onClick={() => setDialog({ is: 'edit', row: null })}>
              <Icon name="plus" size={16} /> Add role
            </button>
          ) : null
        }
      />
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Roles"
            rows={rows}
            rowKey={(r) => r.id}
            dim={(r) => !r.is_active}
            empty="There are no roles."
            columns={[
              { key: 'name', label: 'Role', cell: (r) => (<><b>{r.name}</b>{r.id === me?.role.id ? ' (yours)' : ''}<small>{r.description}</small></>) },
              { key: 'permissions', label: 'Permissions', num: true, cell: (r) => (r.is_super ? 'All' : count(r.permissions.length)) },
              { key: 'users', label: 'Users', num: true, cell: (r) => count(r.users) },
              { key: 'status', label: 'Status', cell: (r) => <OnOff on={r.is_active} /> },
              {
                key: 'act',
                label: 'Actions',
                cell: (r) => {
                  const edit = can('users_roles.edit') && !r.is_super && r.id !== me?.role.id;
                  return (
                    <div className="row-actions">
                      <button type="button" className="btn ghost sm" onClick={() => setDialog({ is: 'edit', row: r })}>
                        {edit ? 'Edit' : 'View'}
                      </button>
                      {can('users_roles.create') && !r.is_super ? (
                        <button type="button" className="btn ghost sm" onClick={() => setDialog({ is: 'edit', row: null, copy: r })}>
                          Copy
                        </button>
                      ) : null}
                      {can('users_roles.delete') && !r.is_super && !r.users ? (
                        <button type="button" className="btn danger sm" onClick={() => setDialog({ is: 'delete', row: r })}>
                          Delete
                        </button>
                      ) : null}
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </Ready>
      {dialog?.is === 'edit' ? <RoleDialog row={dialog.row} copy={dialog.copy} onClose={close} onDone={done} /> : null}
      {dialog?.is === 'delete' ? (
        <ConfirmDialog title={`Delete the role ${dialog.row.name}?`} yes="Delete role" danger onClose={close} save={async () => done((await api.del(`/roles/${dialog.row.id}`)).message)}>
          <p>No user has it.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function RoleDialog({ row, copy, onClose, onDone }: { row: Role | null; copy?: Role; onClose: () => void; onDone: (m: string) => void }) {
  const can = useCan();
  const { user: me } = useSession();
  const from = row ?? copy;
  const form = useForm({ name: row?.name ?? '', is_active: row?.is_active ?? true, permissions: from?.permissions ?? [] });
  const v = form.values;
  const locked = !!row && (row.is_super || row.id === me?.role.id || !can('users_roles.edit'));
  const chosen = new Set(v.permissions);
  return (
    <FormDialog
      title={row ? (locked ? row.name : `Edit ${row.name}`) : copy ? `Copy of ${copy.name}` : 'Add role'}
      form={form}
      size="wide"
      saveLabel={locked ? 'Close' : 'Save'}
      onClose={onClose}
      save={async () => {
        if (locked) return;
        const body = { name: v.name, permissions: v.permissions, is_active: v.is_active };
        onDone((row ? await api.patch(`/roles/${row.id}`, body) : await api.post('/roles', body)).message);
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="name" label="Role name" required disabled={locked} maxLength={80} />
        <CheckField form={form} name="is_active" label="Active" hint="Users of a role that is switched off cannot sign in." disabled={locked} />
      </div>
      <div style={{ marginTop: 14 }}>
        {row?.is_super ? (
          <p className="muted">The Super Admin has every permission.</p>
        ) : (
          <PermissionList
            disabled={locked}
            on={(p) => chosen.has(p)}
            toggle={(p) => form.set('permissions', chosen.has(p) ? v.permissions.filter((x) => x !== p) : [...v.permissions, p])}
            setAll={(keys, value) => form.set('permissions', value ? [...new Set([...v.permissions, ...keys])] : v.permissions.filter((x) => !keys.includes(x)))}
          />
        )}
      </div>
    </FormDialog>
  );
}

/* ── Audit log (PRD §23) ───────────────────────────────────────────────────────────────────────────────────────────── */
const ENTITIES = [
  'batch', 'batch_milestone', 'batch_conflict', 'verification', 'purchase_order', 'invoice', 'payment', 'program', 'course', 'annexure_type', 'annexure_row', 'financial_config', 'milestone_config', 'po_template',
  'po_template_version', 'api_configuration', 'company_profile', 'client', 'centre', 'settings', 'report', 'notification', 'user', 'role', 'system',
];
export function AuditPage() {
  const can = useCan();
  const filters = useFilters(['entity', 'user_id', 'from', 'to']);
  const list = useLoad<AuditRow[]>('/audit-logs', { ...filters.values, page: filters.page });
  const users = useLoad<User[]>(can('users_roles.view') ? '/users' : null, { limit: 200 });
  return (
    <>
      <PageHead title="Audit Log" sub="Who did what, when and why: every change, sign-in, opened or downloaded file and export. Entries are never changed or removed." />
      <FilterBar
        filters={filters}
        show={['from', 'to']}
        extra={[
          { key: 'entity', label: 'Record', all: 'All records', options: ENTITIES.map((value) => ({ value, label: label(value) })) },
          ...(users.data ? [{ key: 'user_id', label: 'User', all: 'Everyone', options: users.data.map((u) => ({ value: u.id, label: u.name })) }] : []),
        ]}
      />
      <Ready of={list}>
        {(rows, meta) => (
          <>
            <Table caption="Audit log" rows={rows} rowKey={(r) => String(r.id)} columns={historyColumns} empty="Nothing matches these filters." />
            <Pager meta={meta} onPage={filters.setPage} />
          </>
        )}
      </Ready>
    </>
  );
}
