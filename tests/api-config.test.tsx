import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ApiNew, ApiPage, split } from '../src/pages/api-config';
import { person, refused, sent, serve, show, type Call } from './server';

const keeper = person('Asha', 'api_config.view', 'api_config.configure', 'api_config.sync');
const FIELDS = ['external_id', 'name', 'course_external_id', 'course_code', 'batch_quantity', 'approved_quantity', 'start_date', 'end_date', 'started_at', 'ended_at'];
const ADDRESS = 'https://ipp.example.test/api/v1/ipp/integrations/invoicing/batches';
const FOUND = { external_id: 'id', name: 'name', course_code: 'course.code', approved_quantity: 'students', start_date: 'start_date', end_date: 'end_date', started_at: 'started_at' };
const saved = {
  id: 'k1', name: 'IPP', base_url: 'https://ipp.example.test', endpoint: '/api/v1/ipp/integrations/invoicing/batches', http_method: 'GET', auth_type: 'BEARER', auth_header_name: null, has_credentials: true, request_params: {}, records_path: '',
  field_mapping: {} as Record<string, string>, date_format: 'YYYY-MM-DD', sync_frequency_minutes: 1, timeout_ms: 15000, auto_start: true, is_enabled: true, last_status: null, last_checked_at: null, last_error: null, last_synced_at: null,
};
/* An API that recognises the fields at the first test, as invoice_api does. */
const page = (at: string, config = saved, routes = {}) => {
  let now = config;
  const answer = { ok: true, http_status: 200, records_found: 20, field_paths: Object.values(FOUND), mapped_preview: { external_id: 'x1', name: 'Batch 1' }, recognised: true };
  const calls = serve({
    'GET /auth/me': { data: keeper },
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
    expect(screen.getByText(/^Nothing was saved\./)).toBeInTheDocument();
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
