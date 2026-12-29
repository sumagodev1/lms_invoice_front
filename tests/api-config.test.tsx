import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ApiList, ApiNew, ApiPage, split } from '../src/pages/api-config';
import { person, refused, sent, serve, show, type Call } from './server';

const keeper = person('Asha', 'api_config.view', 'api_config.configure', 'api_config.sync');
const FIELDS = ['external_id', 'name', 'course_external_id', 'course_code', 'batch_quantity', 'approved_quantity', 'start_date', 'end_date', 'started_at', 'ended_at'];
const ADDRESS = 'https://ipp.example.test/api/v1/ipp/integrations/invoicing/batches';
const FOUND = { external_id: 'id', name: 'name', course_code: 'course.code', approved_quantity: 'students', start_date: 'start_date', end_date: 'end_date', started_at: 'started_at' };
const saved = {
  id: 'k1', name: 'IPP', base_url: 'https://ipp.example.test', endpoint: '/api/v1/ipp/integrations/invoicing/batches', http_method: 'GET', auth_type: 'BEARER', auth_header_name: null, has_credentials: true, request_params: {} as Record<string, string>, records_path: '',
  field_mapping: {} as Record<string, string>, date_format: 'YYYY-MM-DD', sync_frequency_minutes: 1, timeout_ms: 15000, auto_start: true, is_enabled: true, last_status: null, last_checked_at: null, last_error: null, last_synced_at: null, updated_at: new Date().toISOString(),
};
/* An API that recognises the fields at the first test, as invoice_api does. */
const page = (at: string, config = saved, routes = {}) => {
  let now = config;
  const answer = { ok: true, http_status: 200, records_found: 20, field_paths: Object.values(FOUND), mapped_preview: { external_id: 'x1', name: 'Batch 1' }, recognised: true };
  const took = { status: 'SUCCESS', records_received: 20, created: 20, updated: 0, unchanged: 0, skipped: 0, conflicts: 0, error_message: null, errors: [] };
  const calls = serve({
    'GET /auth/me': { data: keeper },
    'GET /lobby/count': { data: { waiting: 0, configured: 0 } },
    'POST /api-configs/k1/sync': () => ({ message: 'Synchronization done', data: now.request_params.started_from ? { ...took, records_received: 0, created: 0 } : took }),
    'GET /api-configs/fields': { data: FIELDS },
    'GET /api-configs/k1': () => ({ data: now }),
    'POST /api-configs': { status: 201, message: 'API configuration saved', data: config },
    'PUT /api-configs/k1': (c: Call) => ({ message: 'API configuration saved', data: (now = { ...now, ...(c.body as object) }) }),
    'POST /api-configs/k1/test': () => {
      const first = !now.field_mapping.external_id;
      if (first) now = { ...now, records_path: 'data', field_mapping: FOUND };
      return { data: { ...answer, recognised: first } };
    },
    ...routes,
  });
  show(<Routes><Route path="/config/api/new" element={<ApiNew />} /><Route path="/config/api/:id" element={<ApiPage />} /></Routes>, at);
  return calls;
};

it('lists the calls that changed something, all of them on request, and what one changed', async () => {
  const call = (id: string, over: object = {}) => ({ id, configuration_name: 'IPP', trigger: 'SCHEDULED', status: 'SUCCESS', started_at: '2026-12-29T05:00:00.000Z', finished_at: '2026-12-29T05:00:01.000Z', records_received: 26, created: 0, updated: 0, unchanged: 26, skipped: 0, conflicts: 0, error_message: null, triggered_by_name: null, ...over });
  const changed = call('l1', { updated: 1, conflicts: 2 });
  const calls = serve({
    'GET /auth/me': { data: keeper },
    'GET /api-configs': { data: [saved] },
    'GET /api-sync-logs': (c: Call) => ({ data: c.query.changes === 'true' ? [changed] : [call('l2'), changed] }),
    'GET /api-sync-logs/l1': { data: { ...changed, errors: [], changes: [{ id: 1, action: 'batch.students_from_api', batch_id: 'b1', batch_name: 'Batch 1', external_code: 'IPP-B-1', before: { approved_quantity: 28 }, after: { approved_quantity: 27 } }] } },
  });
  show(<ApiList />);
  const table = () => within(screen.getByRole('table', { name: 'Call log' }));
  expect(await screen.findByText('1 updated, 2 to review')).toBeInTheDocument();
  expect(table().queryByText('No change')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Show all calls' }));
  expect(await screen.findByText('No change')).toBeInTheDocument();
  await userEvent.click(table().getAllByRole('button', { name: /^Details of the call/ })[1]!);
  const dialog = within(await screen.findByRole('dialog', { name: 'Synchronization' }));
  expect(await dialog.findByText('Number of students changed')).toBeInTheDocument();
  expect(dialog.getByText('28')).toBeInTheDocument();
  expect(dialog.getByText('27')).toBeInTheDocument();
  expect(calls.filter((c) => c.path.includes('/api-sync-logs/')).length).toBe(1);
});

it('says in the list when the schedule does not run', async () => {
  const at = (last_checked_at: string) => ({ ...saved, last_checked_at, updated_at: '2026-01-01T00:00:00.000Z' });
  serve({ 'GET /auth/me': { data: keeper }, 'GET /api-configs': { data: [{ ...at('2026-01-02T00:00:00.000Z'), name: 'Stopped' }, { ...at(new Date().toISOString()), id: 'k2', name: 'Running' }] }, 'GET /api-sync-logs': { data: [] } });
  show(<ApiList />);
  const row = async (name: string) => within((await screen.findByRole('link', { name })).closest('tr')!);
  expect((await row('Stopped')).getByText(/^Not running now/)).toBeInTheDocument();
  expect((await row('Running')).queryByText(/^Not running now/)).not.toBeInTheDocument();
});

it('the address is kept as server and path; what stands behind it becomes a parameter', () => {
  expect(split(`${ADDRESS}?started_from=2026-12-01&x=1`, [{ name: 'x', value: '2' }])).toEqual({
    base_url: 'https://ipp.example.test', endpoint: '/api/v1/ipp/integrations/invoicing/batches', request_params: [{ name: 'x', value: '2' }, { name: 'started_from', value: '2026-12-01' }],
  });
  expect(split('https://ipp.example.test/', [])).toEqual({ base_url: 'https://ipp.example.test', endpoint: '', request_params: [] });
  expect(split('not yet', [])).toEqual({ base_url: 'not yet', endpoint: '', request_params: [] });
});

describe('a new connection', () => {
  it('needs only the address and the token: the answer is read at once and its fields are recognised', async () => {
    const calls = page('/config/api/new');
    await userEvent.type(await screen.findByLabelText(/^Name/), 'IPP');
    await userEvent.type(screen.getByLabelText(/^Address of the API/), ADDRESS);
    await userEvent.type(screen.getByLabelText(/^Token/), 'Bearer made-up-token');
    /* Nothing about fields is asked. */
    expect(screen.getByLabelText(/^Batch id in the API/)).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The API answered with 20 batches')).toBeInTheDocument();
    expect(screen.getByText(/^Its fields were recognised and saved\./)).toBeInTheDocument();
    expect(sent(calls, 'POST', '/api-configs')[0]!.body).toMatchObject({
      name: 'IPP', base_url: 'https://ipp.example.test', endpoint: '/api/v1/ipp/integrations/invoicing/batches', http_method: 'GET', auth_type: 'BEARER', credentials: { token: 'made-up-token' },
      request_params: {}, records_path: '', field_mapping: {}, sync_frequency_minutes: 1, auto_start: true, is_enabled: true,
    });
    expect(sent(calls, 'POST', '/api-configs/k1/test')).toHaveLength(1);
    /* And its batches are taken over without another click. */
    expect(await screen.findByText(/^20 of 20 batches are here: 20 new/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Started Courses' })).toHaveAttribute('href', '/lobby');
    expect(sent(calls, 'POST', '/api-configs/k1/sync')).toHaveLength(1);
    await waitFor(() => expect(screen.getByLabelText(/^Batch id in the API/)).toHaveValue('id'));
    /* What was recognised is saved already. */
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled();
  });
  it('says at the address that it is not one', async () => {
    page('/config/api/new', saved, { 'POST /api-configs': refused(422, 'Validation failed', [{ field: 'body.base_url', message: 'Base URL must be a URL' }]) });
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByLabelText(/^Address of the API/)).toHaveAccessibleDescription('Enter the whole address of the API, beginning with https://'));
  });
});

describe('a connection that exists', () => {
  it('without fields is read as soon as it is saved, and is switched on with one click', async () => {
    const calls = page('/config/api/k1', { ...saved, auto_start: false, is_enabled: false });
    expect(await screen.findByLabelText(/^Address of the API/)).toHaveValue(ADDRESS);
    await userEvent.click(screen.getByRole('button', { name: 'Switch it on' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/^Its fields were recognised and saved\./)).toBeInTheDocument();
    expect(sent(calls, 'PUT')[0]!.body).toMatchObject({ auto_start: true, is_enabled: true, field_mapping: {} });
    expect(sent(calls, 'PUT')).toHaveLength(1);
  });

  it('keeps the fields it knows, and recognises them again on request', async () => {
    const calls = page('/config/api/k1', { ...saved, records_path: 'data', field_mapping: { ...FOUND, name: 'title' } });
    await userEvent.click(await screen.findByText('More settings'));
    expect(screen.getByLabelText('Batch name')).toHaveValue('title');
    await userEvent.click(screen.getByRole('button', { name: 'Recognise them again' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent(calls, 'PUT')[0]?.body).toMatchObject({ records_path: '', field_mapping: {} }));
    await waitFor(() => expect(screen.getByLabelText('Batch name')).toHaveValue('name'));
  });

  it('a test says what was not recognised and what the answer does not have', async () => {
    page('/config/api/k1', { ...saved, field_mapping: { external_id: 'IPP-B-0009', name: 'name', course_code: 'course.code' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText(/^Not recognised: Number of students, Start date, End date\./)).toBeInTheDocument();
    expect(screen.getByText(/^Not found in this batch: Batch id in the API \(IPP-B-0009\)\./)).toBeInTheDocument();
    /* A test saves no batch; it says so, and the way on is beside it. */
    expect(screen.getByText(/^This was only a test/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Take them over now' }));
    expect(await screen.findByText(/^20 of 20 batches are here/)).toBeInTheDocument();
    expect(screen.queryByText(/^This was only a test/)).not.toBeInTheDocument();
  });

  it('asked only from a day on, says so and takes the earlier batches too with one click', async () => {
    const calls = page('/config/api/k1', { ...saved, field_mapping: FOUND, request_params: { started_from: '2026-12-19', kind: 'x' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Synchronize now' }));
    expect(await screen.findByText('The API answered, but with no batch.')).toBeInTheDocument();
    expect(screen.getByText(/^Only batches that start on 19\/12\/2026 or later are asked for/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Take every started batch' }));
    expect(await screen.findByText(/^20 of 20 batches are here/)).toBeInTheDocument();
    expect(sent(calls, 'PUT')[0]!.body).toMatchObject({ request_params: { kind: 'x' }, field_mapping: FOUND });
    expect(screen.queryByText(/^Only batches that start on/)).not.toBeInTheDocument();
  });

  it('says why batches were left out, why a call failed, and that the schedule does not run', async () => {
    let answer: object = { status: 'PARTIAL', records_received: 3, created: 1, updated: 0, unchanged: 0, skipped: 2, conflicts: 0, error_message: null, errors: [{ record: 'a', level: 'skipped', message: 'The batch id is missing' }, { record: 'b', level: 'skipped', message: 'The batch id is missing' }] };
    page('/config/api/k1', { ...saved, field_mapping: FOUND, updated_at: '2026-01-01T00:00:00.000Z' }, { 'POST /api-configs/k1/sync': () => ({ data: answer }) });
    expect(await screen.findByText(/^It should run every minute, but it was never called/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Synchronize now' }));
    expect(await screen.findByText(/^2 batches were not taken over/)).toBeInTheDocument();
    expect(screen.getAllByText('The batch id is missing')).toHaveLength(1);
    answer = { ...answer, status: 'FAILED', records_received: 0, created: 0, skipped: 0, error_message: 'The API refused the token', errors: [] };
    await userEvent.click(screen.getByRole('button', { name: 'Synchronize now' }));
    expect(await screen.findByText('No batch was taken over: The API refused the token')).toBeInTheDocument();
  });

  it('opens the settings when something in them is wrong', async () => {
    const text = 'A field path like batch.start_date';
    page('/config/api/k1', { ...saved, field_mapping: FOUND }, { 'PUT /api-configs/k1': refused(422, 'Validation failed', [{ field: 'body.field_mapping.external_id', message: text }]) });
    const id = await screen.findByLabelText(/^Batch id in the API/);
    await userEvent.type(screen.getByLabelText(/^Name/), ' 2');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(id).toHaveAccessibleDescription(text));
    expect(id).toBeVisible();
  });
});
