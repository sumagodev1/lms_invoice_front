import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SettingsPage } from '../src/pages/settings';
import { person, refused, sent, serve, show } from './server';

/* The company on the invoices and its logo, which is chosen in the same form. */
const company = (over: object = {}) => ({
  id: 'co1', name: 'Test Vendor Pvt Ltd', address: '1 Test Road, Pune 411001', state: 'Maharashtra', state_code: '27', country: 'India', gstin: null, pan: null, email: null, phone: null, bank_name: null, bank_account_name: null,
  bank_account_number: null, bank_ifsc: null, bank_branch: null, signatory_name: null, signatory_designation: null, logo_document_id: null, is_default: true, is_active: true, ...over,
});
const me = { 'GET /auth/me': { data: person('Asha', 'settings.view', 'settings.configure') } };
const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

describe('a company profile', () => {
  it('is added with its logo in one form; a logo that fails does not add the company twice', async () => {
    let fails = true;
    const calls = serve({
      ...me,
      'POST /company-profiles': { status: 201, message: 'Company profile saved', data: company() },
      'PUT /company-profiles/co1': { message: 'Company profile saved', data: company() },
      'POST /company-profiles/co1/logo': () => (fails ? refused(422, 'The logo must be a PNG or JPG image') : { message: 'Logo saved', data: company({ logo_document_id: 'd1' }) }),
    });
    show(<SettingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add company' }));
    const form = within(await screen.findByRole('dialog', { name: 'Add company profile' }));
    await userEvent.type(form.getByLabelText(/Company name/), 'Test Vendor Pvt Ltd');
    await userEvent.type(form.getByLabelText(/Registered address/), '1 Test Road, Pune 411001');
    await userEvent.type(form.getByLabelText(/^State/), 'Maharashtra');
    await userEvent.type(form.getByLabelText(/GST state code/), '27');
    await userEvent.upload(form.getByTestId('logo-file'), png());
    expect(form.getByRole('img', { name: 'The logo chosen' })).toBeInTheDocument();

    await userEvent.click(form.getByRole('button', { name: 'Save' }));
    expect(await form.findByText(/The company is saved, but not its logo: The logo must be a PNG or JPG image/)).toBeInTheDocument();
    fails = false;
    await userEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent(calls, 'POST', '/company-profiles')).toHaveLength(1);
    expect(sent(calls, 'PUT', '/company-profiles/co1')).toHaveLength(1);
    const uploads = sent(calls, 'POST', '/company-profiles/co1/logo');
    expect(((uploads.at(-1)!.body as FormData).get('file') as File).name).toBe('logo.png');
  });

  it('shows its logo, and says what cannot be one', async () => {
    const calls = serve({ ...me, 'GET /company-profiles': { data: [company({ logo_document_id: 'd1' })] } });
    show(<SettingsPage />);
    expect(await screen.findByRole('img', { name: 'Logo of Test Vendor Pvt Ltd' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = within(await screen.findByRole('dialog', { name: 'Edit Test Vendor Pvt Ltd' }));
    expect(form.getByRole('button', { name: 'Choose another logo' })).toBeInTheDocument();
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await userEvent.upload(form.getByTestId('logo-file'), big);
    expect(form.getByRole('alert')).toHaveTextContent('The logo is larger than 2 MB.');
    expect(sent(calls, 'POST')).toHaveLength(0);
  });
});
