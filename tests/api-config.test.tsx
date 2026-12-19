import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { address, ApiNew, ApiPage } from '../src/pages/api-config';
import { person, refused, sent, serve, show } from './server';

const keeper = person('Asha', 'api_config.view', 'api_config.configure', 'api_config.sync');
const FIELDS = ['external_id', 'name', 'course_external_id', 'course_code', 'batch_quantity', 'approved_quantity', 'start_date', 'end_date', 'started_at', 'ended_at'];
const URL_OF_API = 'https://ipp.example.test/api/v1/ipp/integrations/invoicing/batches';
const saved = {
  id: 'k1', name: 'IPP', base_url: 'https://ipp.example.test', endpoint: '', http_method: 'GET', auth_type: 'NONE', auth_header_name: null, has_credentials: false, request_params: {}, records_path: '', field_mapping: {},
  date_format: 'YYYY-MM-DD', sync_frequency_minutes: null, timeout_ms: 15000, auto_start: false, is_enabled: false, last_status: null, last_checked_at: null, last_error: null, last_synced_at: null,
};
const page = (routes = {}, config: object = saved) => {
  const calls = serve({ 'GET /auth/me': { data: keeper }, 'GET /api-configs/fields': { data: FIELDS }, 'GET /api-configs/k1': { data: config }, ...routes });
  show(<Routes><Route path="/config/api/new" element={<ApiNew />} /><Route path="/config/api/:id" element={<ApiPage />} /></Routes>, '/config/api/k1');
  return calls;
};

describe('the address of an API', () => {
  const of = (base_url: string, endpoint = '') => {
    const a = address({ base_url, endpoint, request_params: [] });
    return [a.base_url, a.endpoint];
  };
  it('is taken apart when the whole of it is pasted as the base URL', () => {
    const apart = ['https://ipp.example.test', '/api/v1/ipp/integrations/invoicing/batches'];
    expect(of(URL_OF_API)).toEqual(apart);
    expect(of(URL_OF_API, '/ipp/integrations/invoicing/batches')).toEqual(apart);
    expect(of(`${URL_OF_API}/`, '/api/v1/ipp/integrations/invoicing/batches')).toEqual(apart);
    expect(of('https://ipp.example.test/api/v1', '/api/v1/ipp/integrations/invoicing/batches')).toEqual(apart);
  });
  it('stays as entered otherwise, and parameters behind it become parameters of the request', () => {
    expect(of('https://ipp.example.test/api/v1', 'ipp/batches')).toEqual(['https://ipp.example.test/api/v1', '/ipp/batches']);
    expect(of('https://ipp.example.test', '')).toEqual(['https://ipp.example.test', '']);
    expect(of('not yet', '/x')).toEqual(['not yet', '/x']);
    expect(address({ base_url: `${URL_OF_API}?started_from=2026-12-01&x=1`, endpoint: '', request_params: [{ name: 'x', value: '2' }] })).toEqual({
      base_url: 'https://ipp.example.test', endpoint: '/api/v1/ipp/integrations/invoicing/batches', request_params: [{ name: 'x', value: '2' }, { name: 'started_from', value: '2026-12-01' }],
    });
  });
});

describe('an API connection that exists', () => {
  it('explains the batch id, and is filled in for IPP with one click, keeping what is entered', async () => {
    const calls = page({ 'PUT /api-configs/k1': { message: 'API configuration saved', data: { ...saved, has_credentials: true } } });
    const id = await screen.findByLabelText(/^Batch id in the API/);
    expect(id).toHaveAccessibleDescription(/The name of the field, for IPP: id\. By it a batch is recognised/);
    const base = screen.getByLabelText(/^Base URL/);
    await userEvent.clear(base);
    await userEvent.type(base, URL_OF_API);
    await userEvent.click(screen.getByRole('button', { name: 'Fill in the IPP settings' }));
    expect(base).toHaveValue('https://ipp.example.test');
    expect(screen.getByText(`Called: ${URL_OF_API}`)).toBeInTheDocument();
    expect(id).toHaveValue('id');
    expect(screen.queryByRole('button', { name: 'Fill in the IPP settings' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Token/), 'Bearer made-up-token');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent(calls, 'PUT')).toHaveLength(1));
    /* No started_from is added to a connection that had none: it would leave batches out. */
    expect(sent(calls, 'PUT')[0]!.body).toMatchObject({
      name: 'IPP', base_url: 'https://ipp.example.test', endpoint: '/api/v1/ipp/integrations/invoicing/batches', auth_type: 'BEARER', credentials: { token: 'made-up-token' }, records_path: 'data',
      request_params: {}, field_mapping: { external_id: 'id', course_external_id: 'course.id', approved_quantity: 'students', ended_at: 'ended_at' }, auto_start: true, is_enabled: true,
    });
  });

  it('shows what is missing at the batch id itself', async () => {
    const text = 'Enter the name of the field that identifies a batch in the answer, for IPP: id';
    page({ 'PUT /api-configs/k1': refused(422, 'Validation failed', [{ field: 'body.field_mapping.external_id', message: text }]) });
    const id = await screen.findByLabelText(/^Batch id in the API/);
    await userEvent.click(screen.getByRole('checkbox', { name: /Synchronization is on/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(id).toHaveAccessibleDescription(text));
    expect(id).toBeInvalid();
  });

  it('a test names the fields that the answer does not have', async () => {
    const config = { ...saved, field_mapping: { external_id: 'IPP-B-0009', name: 'name' } };
    page({ 'POST /api-configs/k1/test': { data: { ok: true, http_status: 200, records_found: 20, field_paths: ['id', 'name'], mapped_preview: { external_id: null, name: 'Batch 1' } } } }, config);
    await userEvent.click(await screen.findByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText(/Not found in the first record: Batch id in the API \(IPP-B-0009\)\. Enter the name of a field, not a value\./)).toBeInTheDocument();
    expect(screen.getByText(/answered with 20 records/)).toBeInTheDocument();
  });
});
