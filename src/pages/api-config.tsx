import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { CheckField, ConfirmDialog, Field, FormBox, orNull, SelectField, TextField, useForm, whole, type Form } from '../components/form';
import { valueText } from '../components/history';
import { Table } from '../components/table';
import { Badge, Card, Details, Icon, Modal, Notice, OnOff, PageHead, Ready, useToast } from '../components/ui';
import { count, dateTime, fieldLabel, label, today } from '../format';
import { useAction, useLoad } from '../hooks';
import { useCan } from '../session';
import type { ApiConfig, SyncLog } from '../types';

/* ── The third-party batch API (PRD §4.1–4.6) ──────────────────────────────────────────────────────────────────────── */
export function ApiList() {
  const can = useCan();
  const list = useLoad<ApiConfig[]>('/api-configs');
  return (
    <>
      <PageHead
        title="Batch API"
        sub="Where programs, courses and batches are fetched from, how its fields map to SARTHI, and what each synchronization did."
        actions={
          can('api_config.configure') ? (
            <Link className="btn" to="/config/api/new">
              <Icon name="plus" size={16} /> New connection
            </Link>
          ) : null
        }
      />
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="API connections"
            rows={rows}
            rowKey={(c) => c.id}
            empty="No API is connected. Batches can still be entered by hand."
            columns={[
              { key: 'name', label: 'Connection', cell: (c) => (<><Link to={`/config/api/${c.id}`}>{c.name}</Link><small>{c.base_url}</small></>) },
              { key: 'every', label: 'Runs', cell: (c) => (c.is_enabled && c.sync_frequency_minutes ? (c.sync_frequency_minutes === 1 ? 'Every minute' : `Every ${c.sync_frequency_minutes} minutes`) : 'Only by hand') },
              { key: 'on', label: 'Status', cell: (c) => <OnOff on={c.is_enabled} yes="On" /> },
              { key: 'last', label: 'Last call', cell: (c) => (<>{c.last_status ? <Badge status={c.last_status} /> : '–'}<small>{dateTime(c.last_checked_at)}</small></>) },
              { key: 'synced', label: 'Last synchronized', nowrap: true, cell: (c) => dateTime(c.last_synced_at) },
            ]}
          />
        )}
      </Ready>
    </>
  );
}

/* ── The form ──────────────────────────────────────────────────────────────────────────────────────────────────────── */
const EMPTY = {
  name: '',
  base_url: '',
  endpoint: '',
  http_method: 'GET',
  auth_type: 'NONE',
  auth_header_name: '',
  records_path: '',
  date_format: 'YYYY-MM-DD',
  sync_frequency_minutes: '',
  timeout_s: '15',
  auto_start: false,
  is_enabled: false,
  request_params: [] as { name: string; value: string }[],
  field_mapping: {} as Record<string, string>,
  /* Write-only: the server never gives stored credentials back. Empty = keep them. */
  key: '',
  token: '',
  username: '',
  password: '',
};
type Values = typeof EMPTY;
const toForm = (c: ApiConfig): Values => ({
  ...EMPTY,
  name: c.name,
  base_url: c.base_url,
  endpoint: c.endpoint,
  http_method: c.http_method,
  auth_type: c.auth_type,
  auth_header_name: c.auth_header_name ?? '',
  records_path: c.records_path,
  date_format: c.date_format,
  sync_frequency_minutes: String(c.sync_frequency_minutes ?? ''),
  timeout_s: String(c.timeout_ms / 1000),
  auto_start: c.auto_start,
  is_enabled: c.is_enabled,
  request_params: Object.entries(c.request_params).map(([name, v]) => ({ name, value: String(v ?? '') })),
  field_mapping: { ...c.field_mapping },
});
const MAP: Record<string, string> = {
  external_id: 'Batch id in the API', batch_code: 'Batch code in the API', name: 'Batch name', program_external_id: 'Program id in the API', course_external_id: 'Course id in the API', centre_external_id: 'Centre id in the API',
  approved_quantity: 'Approved candidates', started_at: 'Started at (date and time)', ended_at: 'Ended at (date and time)',
};
/* What docs/IPP_REQUIREMENT_STARTED_BATCHES.md agrees on: everything but the address and the key. */
const IPP_PATH = '/ipp/integrations/invoicing/batches';
const IPP = {
  endpoint: `/api/v1${IPP_PATH}`, http_method: 'GET', auth_type: 'BEARER', records_path: 'data', date_format: 'YYYY-MM-DD', sync_frequency_minutes: '1', auto_start: true, is_enabled: true,
  field_mapping: {
    external_id: 'id', batch_code: 'code', name: 'name', program_code: 'program.code', program_name: 'program.name', course_external_id: 'course.id', course_code: 'course.code', course_name: 'course.name',
    centre_external_id: 'centre.id', centre_code: 'centre.code', centre_name: 'centre.name', district_name: 'district.name', batch_quantity: 'size', approved_quantity: 'students', start_date: 'start_date', end_date: 'end_date', started_at: 'started_at', ended_at: 'ended_at',
  } as Record<string, string>,
} satisfies Partial<Values>;

/*
 * The address as server and path. People paste the whole address of the API as its base URL, also when the path is filled in
 * already: it is taken apart instead of calling a path twice. Parameters behind a "?" become parameters of the request.
 */
export function address(v: Pick<Values, 'base_url' | 'endpoint' | 'request_params'>): Pick<Values, 'base_url' | 'endpoint' | 'request_params'> {
  const path = v.endpoint.trim().replace(/^(?=[^/])/, '/');
  const typed = { base_url: v.base_url.trim(), endpoint: path, request_params: v.request_params };
  let u: URL;
  try {
    u = new URL(typed.base_url);
  } catch {
    return typed;
  }
  const own = u.pathname.replace(/\/+$/, '');
  const request_params = [...v.request_params, ...[...u.searchParams].filter(([k]) => !v.request_params.some((p) => p.name === k)).map(([name, value]) => ({ name, value }))];
  if (own && (!path || own.endsWith(path))) return { base_url: u.origin, endpoint: own, request_params };
  if (own && path.startsWith(`${own}/`)) return { base_url: u.origin, endpoint: path, request_params };
  return { base_url: u.search ? u.origin + own : typed.base_url, endpoint: path, request_params };
}
/* Fills in what is known of IPP; what is entered already (name, address, key, parameters) stays. */
const withIpp = (v: Values): Partial<Values> => {
  const at = address(v);
  const whole = at.base_url + at.endpoint;
  return { ...IPP, name: v.name || 'IPP', ...(whole.includes(IPP_PATH) ? at : address({ ...at, endpoint: at.base_url.replace(/\/+$/, '').endsWith('/api/v1') ? IPP_PATH : IPP.endpoint })) };
};
const lacksIpp = (v: Values) => !v.field_mapping.external_id || (/\bipp\b/i.test(v.base_url + v.endpoint) && Object.keys(IPP.field_mapping).some((k) => !v.field_mapping[k]));
const mapLabel = (k: string) => MAP[k] ?? fieldLabel(k);
const credentials = (v: Values) =>
  v.auth_type === 'API_KEY_HEADER' && v.key ? { key: v.key } : v.auth_type === 'BEARER' && v.token ? { token: v.token.trim().replace(/^bearer\s+/i, '') } : v.auth_type === 'BASIC' && (v.username || v.password) ? { username: v.username, password: v.password } : undefined;
const toBody = (typed: Values) => {
  const v = { ...typed, ...address(typed) };
  return {
    name: v.name,
    base_url: v.base_url,
    endpoint: v.endpoint,
    http_method: v.http_method,
    auth_type: v.auth_type,
    auth_header_name: v.auth_type === 'API_KEY_HEADER' ? orNull(v.auth_header_name) : null,
    credentials: credentials(v),
    request_params: Object.fromEntries(v.request_params.filter((p) => p.name.trim()).map((p) => [p.name.trim(), p.value])),
    records_path: v.records_path.trim(),
    field_mapping: Object.fromEntries(Object.entries(v.field_mapping).filter(([, p]) => p.trim()).map(([k, p]) => [k, p.trim()])),
    date_format: v.date_format,
    sync_frequency_minutes: whole(v.sync_frequency_minutes),
    timeout_ms: /^\d+$/.test(v.timeout_s.trim()) ? Number(v.timeout_s) * 1000 : undefined,
    auto_start: v.auto_start,
    is_enabled: v.is_enabled,
  };
};

function Secret({ form, name, label: text, stored }: { form: Form<Values>; name: 'key' | 'token' | 'password'; label: string; stored: boolean }) {
  return (
    <Field label={text} required={!stored} error={form.errors.credentials} hint={stored ? 'Stored encrypted. Leave empty to keep it.' : 'Stored encrypted and never shown again.'}>
      {(a) => <input {...a} className="inp" type="password" autoComplete="new-password" value={form.values[name]} onChange={(e) => { form.set(name, e.target.value); form.setErrors({ ...form.errors, credentials: '' }); }} />}
    </Field>
  );
}

function Fields({ form, disabled, stored, paths }: { form: Form<Values>; disabled?: boolean; stored: boolean; paths: string[] }) {
  const v = form.values;
  const fields = useLoad<string[]>('/api-configs/fields');
  const params = v.request_params;
  const same = stored;
  const at = address(v);
  return (
    <>
      <div className="form-grid" onBlur={() => JSON.stringify(at) !== JSON.stringify({ base_url: v.base_url, endpoint: v.endpoint, request_params: params }) && form.patch(at)}>
        <TextField form={form} name="name" label="Name" required disabled={disabled} maxLength={120} />
        <SelectField form={form} name="http_method" label="Method" disabled={disabled} options={[{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }]} />
        <TextField form={form} name="base_url" label="Base URL" type="url" required disabled={disabled} maxLength={500} placeholder="https://" hint="The whole address of the API can be pasted here." />
        <TextField form={form} name="endpoint" label="Path" disabled={disabled} maxLength={500} placeholder="/v1/batches" hint={at.base_url ? `Called: ${at.base_url.replace(/\/+$/, '')}${at.endpoint}` : undefined} />
      </div>
      <h3>Access</h3>
      <div className="form-grid">
        <SelectField
          form={form}
          name="auth_type"
          label="Authentication"
          disabled={disabled}
          options={[{ value: 'NONE', label: 'None' }, { value: 'API_KEY_HEADER', label: 'API key in a header' }, { value: 'BEARER', label: 'Bearer token' }, { value: 'BASIC', label: 'User name and password' }]}
        />
        {v.auth_type === 'API_KEY_HEADER' ? <TextField form={form} name="auth_header_name" label="Header" required disabled={disabled} placeholder="X-API-Key" maxLength={80} /> : null}
        {disabled ? null : (
          <>
            {v.auth_type === 'API_KEY_HEADER' ? <Secret form={form} name="key" label="API key" stored={same} /> : null}
            {v.auth_type === 'BEARER' ? <Secret form={form} name="token" label="Token" stored={same} /> : null}
            {v.auth_type === 'BASIC' ? (
              <>
                <TextField form={form} name="username" label="User name" required={!same} maxLength={200} />
                <Secret form={form} name="password" label="Password" stored={same} />
              </>
            ) : null}
          </>
        )}
      </div>
      <h3>Request</h3>
      <div className="form-grid">
        <fieldset className="wide" disabled={disabled}>
          <legend>Parameters sent with each call</legend>
          {params.map((p, n) => (
            <div key={n} className="filters" style={{ marginBottom: 8 }}>
              <div className="filter">
                <input className="inp" aria-label={`Name of parameter ${n + 1}`} placeholder="Name" value={p.name} onChange={(e) => form.set('request_params', params.map((x, i) => (i === n ? { ...x, name: e.target.value } : x)))} />
              </div>
              <div className="filter search">
                <input className="inp" aria-label={`Value of parameter ${n + 1}`} placeholder="Value" value={p.value} onChange={(e) => form.set('request_params', params.map((x, i) => (i === n ? { ...x, value: e.target.value } : x)))} />
              </div>
              {disabled ? null : (
                <button type="button" className="btn ghost sm clear" onClick={() => form.set('request_params', params.filter((_x, i) => i !== n))}>
                  Remove
                </button>
              )}
            </div>
          ))}
          {disabled ? (params.length ? null : <span className="muted small">None.</span>) : (
            <button type="button" className="link-btn small" onClick={() => form.set('request_params', [...params, { name: '', value: '' }])}>
              Add a parameter
            </button>
          )}
          {params.some((p) => p.name.trim() === 'started_from') ? <p className="hint">started_from: IPP then gives only the batches that start on that day or later. Without it, it gives every started batch.</p> : null}
        </fieldset>
        <TextField form={form} name="records_path" label="Where the records are" disabled={disabled} placeholder="data.batches" hint="The path to the list in the answer. Empty: the answer itself is the list." />
        <SelectField form={form} name="date_format" label="Dates are written as" disabled={disabled} options={['YYYY-MM-DD', 'DD-MM-YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY'].map((x) => ({ value: x, label: x }))} />
        <TextField form={form} name="timeout_s" label="Give up after (seconds)" inputMode="numeric" disabled={disabled} />
      </div>
      <h3>Fields</h3>
      <p className="muted small dialog-text">For each SARTHI field, the name this field has in the answer of the API, not a value: for IPP, id, name or course.code. Only the batch id is needed; what is left empty stays empty in the batches. {paths.length ? 'The paths found by the last test are offered as you type.' : 'Test the connection after saving to see the paths it offers.'}</p>
      {Object.entries(form.errors).filter(([k, m]) => k.startsWith('field_mapping') && !(fields.data ?? []).some((f) => k === `field_mapping.${f}`) && m).map(([k, m]) => <Notice key={k} tone="error">{m}</Notice>)}
      <datalist id="api-paths">
        {paths.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <div className="form-grid three">
        {(fields.data ?? []).map((k) => (
          <Field
            key={k}
            label={mapLabel(k)}
            required={k === 'external_id'}
            error={form.errors[`field_mapping.${k}`]}
            hint={k === 'external_id' ? 'The name of the field, for IPP: id. By it a batch is recognised at every synchronization, so it is updated and never added twice.' : undefined}
          >
            {(a) => (
              <input
                {...a}
                className="inp"
                list="api-paths"
                disabled={disabled}
                placeholder={IPP.field_mapping[k] ? `for IPP: ${IPP.field_mapping[k]}` : undefined}
                value={v.field_mapping[k] ?? ''}
                onChange={(e) => {
                  form.patch({ field_mapping: { ...v.field_mapping, [k]: e.target.value } });
                  form.setErrors({ ...form.errors, [`field_mapping.${k}`]: '' });
                }}
              />
            )}
          </Field>
        ))}
      </div>
      <h3>Schedule</h3>
      <div className="form-grid">
        <CheckField form={form} name="is_enabled" label="Synchronization is on" hint="Needs the field Batch id in the API above." disabled={disabled} />
        <TextField form={form} name="sync_frequency_minutes" label="Every (minutes)" inputMode="numeric" disabled={disabled} hint="At least 1. Empty: only by hand." />
        <CheckField form={form} name="auto_start" label="Started batches go on by themselves" disabled={disabled} hint="New programs and courses are added. A batch that has started there is approved here without a person as soon as its course has its Annexure and fee; until then it waits under Started Courses." />
      </div>
    </>
  );
}

export function ApiNew() {
  const go = useNavigate();
  const toast = useToast();
  const form = useForm(EMPTY);
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      try {
        const r = await api.post<ApiConfig>('/api-configs', toBody(form.values));
        toast(r.message);
        go(`/config/api/${r.data.id}`);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  return (
    <>
      <PageHead title="New API connection" back={{ to: '/config/api', label: 'Batch API' }} />
      <Card>
        <FormBox
          onSubmit={save}
          error={error}
          shown={shown(form.errors)}
          actions={
            <>
              <Link className="btn ghost" to="/config/api">
                Cancel
              </Link>
              <button className="btn" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </>
          }
        >
          <FillIpp onFill={() => form.patch(withIpp({ ...form.values, request_params: form.values.request_params.length ? form.values.request_params : [{ name: 'started_from', value: today() }] }))} />
          <Fields form={form} stored={false} paths={[]} />
        </FormBox>
      </Card>
    </>
  );
}
const FillIpp = ({ onFill }: { onFill: () => void }) => (
  <Notice tone="info">
    For the started courses of IPP, every setting is known except the address and the token.{' '}
    <button type="button" className="link-btn" onClick={onFill}>
      Fill in the IPP settings
    </button>
  </Notice>
);
const shown = (errors: Record<string, string>) => [...Object.keys(EMPTY), 'credentials', ...Object.keys(errors).filter((k) => k.startsWith('field_mapping'))];

/* ── One connection: its settings, a test, a synchronization, the log ──────────────────────────────────────────────── */
interface TestResult {
  ok: boolean;
  http_status: number | null;
  records_found?: number;
  field_paths?: string[];
  mapped_preview?: Record<string, unknown> | null;
  error?: string;
}
export function ApiPage() {
  const { id } = useParams();
  const config = useLoad<ApiConfig>(`/api-configs/${id}`);
  return <Ready of={config}>{(c) => <Connection key={c.id} c={c} put={config.put} reload={config.reload} />}</Ready>;
}

function Connection({ c, put, reload }: { c: ApiConfig; put: (c: ApiConfig) => void; reload: () => void }) {
  const can = useCan();
  const go = useNavigate();
  const toast = useToast();
  const may = can('api_config.configure');
  const form = useForm(toForm(c));
  const [saved, setSaved] = useState(form.values);
  const dirty = JSON.stringify(saved) !== JSON.stringify(form.values);
  const logs = useLoad<SyncLog[]>(`/api-configs/${c.id}/sync-logs`, { limit: 50 });
  const { busy, error, run } = useAction();
  const test = useAction();
  const sync = useAction();
  const [result, setResult] = useState<TestResult | null>(null);
  const [remove, setRemove] = useState(false);
  const [log, setLog] = useState<string | null>(null);
  const save = () =>
    run(async () => {
      try {
        const r = await api.put<ApiConfig>(`/api-configs/${c.id}`, toBody(form.values));
        const clean = { ...form.values, key: '', token: '', username: '', password: '' };
        form.patch(clean);
        form.setErrors({});
        setSaved(clean);
        put(r.data);
        toast(r.message);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  return (
    <>
      <PageHead
        title={c.name}
        sub={`${c.http_method} ${c.base_url}${c.endpoint}`}
        back={{ to: '/config/api', label: 'Batch API' }}
        actions={
          <>
            <OnOff on={c.is_enabled} yes="On" />
            {may ? (
              <button type="button" className="btn danger" onClick={() => setRemove(true)}>
                Remove
              </button>
            ) : null}
            {may ? (
              <button type="button" className="btn ghost" disabled={test.busy || dirty} title={dirty ? 'Save the changes first' : undefined} onClick={() => void test.run(async () => { setResult((await api.post<TestResult>(`/api-configs/${c.id}/test`)).data); reload(); })}>
                {test.busy ? 'Testing…' : 'Test connection'}
              </button>
            ) : null}
            {can('api_config.sync') ? (
              <button
                type="button"
                className="btn"
                disabled={sync.busy || dirty}
                title={dirty ? 'Save the changes first' : undefined}
                onClick={() =>
                  void sync.run(async () => {
                    toast((await api.post(`/api-configs/${c.id}/sync`)).message);
                    logs.reload();
                    reload();
                  })
                }
              >
                {sync.busy ? 'Synchronizing…' : 'Synchronize now'}
              </button>
            ) : null}
          </>
        }
      />
      {test.error ? <Notice tone="error">{test.error.message}</Notice> : null}
      {sync.error ? <Notice tone="error">{sync.error.message}</Notice> : null}
      {c.last_status === 'FAILED' && !result ? (
        <Notice tone="warn">
          The last call on {dateTime(c.last_checked_at)} failed: {c.last_error}. Batches can be entered by hand meanwhile.
        </Notice>
      ) : null}
      {result ? <Tested r={result} mapping={c.field_mapping} /> : null}
      <Card title="Synchronizations" sub="The last 50." flush>
        <Ready of={logs}>
          {(rows) => (
            <Table
              caption="Synchronizations"
              rows={rows}
              rowKey={(l) => l.id}
              empty="It has not run yet."
              columns={[
                { key: 'when', label: 'Started', nowrap: true, cell: (l) => dateTime(l.started_at) },
                { key: 'trigger', label: 'By', cell: (l) => l.triggered_by_name ?? (l.trigger === 'MANUAL' ? 'By hand' : 'Schedule') },
                { key: 'status', label: 'Result', cell: (l) => (<><Badge status={l.status} />{l.error_message ? <small>{l.error_message}</small> : null}</>) },
                { key: 'received', label: 'Received', num: true, cell: (l) => count(l.records_received) },
                { key: 'created', label: 'New', num: true, cell: (l) => count(l.created) },
                { key: 'updated', label: 'Updated', num: true, cell: (l) => count(l.updated) },
                { key: 'unchanged', label: 'Unchanged', num: true, cell: (l) => count(l.unchanged) },
                { key: 'skipped', label: 'Skipped', num: true, cell: (l) => count(l.skipped) },
                { key: 'conflicts', label: 'Differences', num: true, cell: (l) => count(l.conflicts) },
                { key: 'open', label: 'Details', cell: (l) => <button type="button" className="link-btn" onClick={() => setLog(l.id)}>Open</button> },
              ]}
            />
          )}
        </Ready>
      </Card>
      <Card title="Connection">
        <FormBox
          onSubmit={save}
          error={error}
          shown={shown(form.errors)}
          actions={
            may ? (
              <button className="btn" disabled={busy || !dirty}>
                {busy ? 'Saving…' : dirty ? 'Save' : 'Saved'}
              </button>
            ) : null
          }
        >
          {may && lacksIpp(form.values) ? <FillIpp onFill={() => form.patch(withIpp(form.values))} /> : null}
          <Fields form={form} disabled={!may} stored={c.has_credentials && form.values.auth_type === c.auth_type} paths={result?.field_paths ?? []} />
        </FormBox>
      </Card>
      {log ? <LogDialog id={log} onClose={() => setLog(null)} /> : null}
      {remove ? (
        <ConfirmDialog
          title={`Remove ${c.name}?`}
          yes="Remove connection"
          danger
          onClose={() => setRemove(false)}
          save={async () => {
            toast((await api.del(`/api-configs/${c.id}`)).message);
            go('/config/api', { replace: true });
          }}
        >
          <p>Nothing is synchronized from it any more. The batches and the log stay.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function Tested({ r, mapping }: { r: TestResult; mapping: Record<string, string> }) {
  if (!r.ok)
    return (
      <Notice tone="error">
        The API call failed{r.http_status ? ` (HTTP ${r.http_status})` : ''}: {r.error}
      </Notice>
    );
  /* A record may leave a field out, so this is a hint and no error; without the batch id nothing can be taken over. */
  const missing = r.field_paths?.length ? Object.entries(mapping).filter(([, p]) => !r.field_paths!.includes(p)) : [];
  return (
    <Card title={`The API answered with ${count(r.records_found)} ${r.records_found === 1 ? 'record' : 'records'}`} sub="Nothing was saved. This is how the first record is read with the mapping below.">
      {r.mapped_preview && Object.keys(r.mapped_preview).length ? <Details items={Object.entries(r.mapped_preview).map(([k, v]) => [mapLabel(k), valueText(v)])} /> : <p className="muted">No field is mapped yet.</p>}
      {!mapping.external_id ? <Notice tone="warn">Enter the batch id under Fields below; without it no batch can be taken over.</Notice> : null}
      {missing.length ? <Notice tone="warn">Not found in the first record: {missing.map(([k, p]) => `${mapLabel(k)} (${p})`).join(', ')}. Enter the name of a field, not a value.</Notice> : null}
      {r.field_paths?.length ? (
        <p className="small" style={{ marginTop: 14 }}>
          Fields in the record: <span className="muted">{r.field_paths.join(', ')}</span>
        </p>
      ) : null}
    </Card>
  );
}

function LogDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const log = useLoad<SyncLog>(`/api-sync-logs/${id}`);
  return (
    <Modal title="Synchronization" onClose={onClose} size="wide">
      <Ready of={log}>
        {(l) => (
          <>
            <Details
              items={[
                ['Started', dateTime(l.started_at)],
                ['Ended', dateTime(l.finished_at)],
                ['Result', label(l.status)],
                ['Received', count(l.records_received)],
                ['New / updated / unchanged', `${l.created} / ${l.updated} / ${l.unchanged}`],
                ['Skipped', count(l.skipped)],
              ]}
            />
            {l.error_message ? <p style={{ marginTop: 14 }}>{l.error_message}</p> : null}
            <h3 style={{ margin: '18px 0 8px' }}>Records skipped or with a warning</h3>
            <Table
              caption="Records skipped or with a warning"
              rows={l.errors ?? []}
              rowKey={(_e, i) => String(i)}
              empty="None."
              columns={[
                { key: 'record', label: 'Record', cell: (e) => e.record },
                { key: 'level', label: 'Result', cell: (e) => (e.level === 'skipped' ? 'Skipped' : 'Warning') },
                { key: 'message', label: 'Reason', cell: (e) => e.message },
              ]}
            />
          </>
        )}
      </Ready>
    </Modal>
  );
}
