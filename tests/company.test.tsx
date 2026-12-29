import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SettingsPage } from '../src/pages/settings';
import { person, refused, sent, serve, show } from './server';

/* The company on the invoices and its logo, which is chosen in the same form. */
const company = (over: object = {}) => ({
  id: 'co1', name: 'Test Vendor Pvt Ltd', address: '1 Test Road, Pune 411001', state: 'Maharashtra', state_code: '27', country: 'India', gstin: null, pan: null, email: null, phone: null, bank_name: null, bank_account_name: null,
  bank_account_number: null, bank_ifsc: null, bank_branch: null, signatory_name: null, signatory_designation: null, logo_document_id: null, ...over,
});
const me = { 'GET /auth/me': { data: person('Asha', 'settings.view', 'settings.configure') } };
const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

describe('the company', () => {
  it('is entered with its logo in one form; a logo that fails is sent again', async () => {
    let fails = true;
    const calls = serve({
      ...me,
      'GET /company': { data: null },
      'PUT /company': { message: 'Company saved', data: company() },
      'POST /company/logo': () => (fails ? refused(422, 'The logo must be a PNG or JPG image') : { message: 'Logo saved', data: company({ logo_document_id: 'd1' }) }),
    });
    show(<SettingsPage />);
    expect(await screen.findByText(/No company yet/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Company name/), 'Test Vendor Pvt Ltd');
    await userEvent.type(screen.getByLabelText(/Registered address/), '1 Test Road, Pune 411001');
    await userEvent.type(screen.getByLabelText(/^State/), 'Maharashtra');
    await userEvent.type(screen.getByLabelText(/GST state code/), '27');
    await userEvent.upload(screen.getByTestId('logo-file'), png());
    expect(screen.getByRole('img', { name: 'The logo chosen' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save company' }));
    expect(await screen.findByText(/The company is saved, but not its logo: The logo must be a PNG or JPG image/)).toBeInTheDocument();
    fails = false;
    await userEvent.click(screen.getByRole('button', { name: 'Save company' }));
    expect(await screen.findByRole('img', { name: 'Logo of Test Vendor Pvt Ltd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled();
    expect(sent(calls, 'PUT', '/company')[0]!.body).not.toHaveProperty('is_active');
    const uploads = sent(calls, 'POST', '/company/logo');
    expect(uploads).toHaveLength(2);
    expect(((uploads.at(-1)!.body as FormData).get('file') as File).name).toBe('logo.png');
  });

  it('shows its logo, which can be removed, and says what cannot be one', async () => {
    const calls = serve({ ...me, 'GET /company': { data: company({ logo_document_id: 'd1' }) }, 'DELETE /company/logo': { message: 'Logo removed', data: company() } });
    show(<SettingsPage />);
    expect(await screen.findByRole('img', { name: 'Logo of Test Vendor Pvt Ltd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose another logo' })).toBeInTheDocument();
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await userEvent.upload(screen.getByTestId('logo-file'), big);
    expect(screen.getByRole('alert')).toHaveTextContent('The logo is larger than 2 MB.');
    expect(sent(calls, 'POST')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Remove logo' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove logo' }));
    expect(await screen.findByText('Logo removed')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('img', { name: /Logo of/ })).not.toBeInTheDocument());
  });

  it('fills in the engagement order of a client that has none; it is kept only when saved, and can be typed over', async () => {
    const client = { id: 'c1', name: 'First Client', billing_address: '1 Test Road', state: 'Maharashtra', state_code: '27', country: 'India', gstin: null, buyer_name: null, vendor_code: null, engagement_order: null, is_active: true, is_default: true };
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'settings.view', 'settings.configure', 'batches.view') },
      'GET /company': { data: company() }, 'GET /clients': { data: [client] }, 'PUT /clients/c1': { message: 'Client saved', data: client },
      'GET /batches/engagement-order': { data: { order: 'TEST/WO/03 dated 10/12/2026', from: 'LAST_BATCH', batch_order: null } },
    });
    show(<SettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Clients' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const order = within(screen.getByRole('dialog')).getByLabelText(/^Engagement order/);
    await waitFor(() => expect(order).toHaveValue('TEST/WO/03 dated 10/12/2026'));
    await userEvent.type(order, ' A');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent(calls, 'PUT')[0]?.body).toMatchObject({ engagement_order: 'TEST/WO/03 dated 10/12/2026 A' }));
  });

  it('can only be looked at without the permission to change it', async () => {
    serve({ 'GET /auth/me': { data: person('Asha', 'settings.view') }, 'GET /company': { data: company() } });
    show(<SettingsPage />);
    expect(await screen.findByLabelText(/Company name/)).toBeDisabled();
    expect(screen.getByLabelText(/^State/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Save|logo/ })).not.toBeInTheDocument();
  });
});
