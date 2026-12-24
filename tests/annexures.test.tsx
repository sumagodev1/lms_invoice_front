import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api';
import { Failure } from '../src/components/ui';
import { AnnexurePage, AnnexuresPage } from '../src/pages/annexures';
import { person, refused, sent, serve, show } from './server';

const rules = {
  milestone_types: { MID_COURSE: [], COMPLETION: [], ASSESSMENT: [], PLACEMENT: ['PLACEMENT'], CUSTOM: [] },
  first_milestone: null,
  placement_last: true,
};
const annexure = (change: object = {}) => ({
  id: 'a2', code: 'ANNEXURE_2', name: 'Annexure 2', description: null, workflow: 'ANNEXURE_2', is_active: true, rules, invoice_description: '{COURSE} – Batch {BATCH} – {MILESTONE}', active_milestone_sets: 1, batches: 3,
  auto_invoice: false, invoice_mail_to: [], reminder_days: 7, ready_milestones: 0, delete_problem: null, ...change,
});
const item = (sequence: number, name: string, percentage: string, eligibility_type: string, over: object = {}) => ({
  sequence, code: `M${sequence}`, name, percentage, description: null, eligibility_type, eligibility_condition: 'As agreed', date_method: 'END_DATE', date_value: null, fixed_date: null,
  required_verifications: [], required_documents: [], requires_approval: true, placement_threshold: null, not_payable_after_days: null, payment_terms_days: null, ...over,
});
const config = (over: object = {}) => ({
  id: 'c1', annexure_type_id: 'a2', annexure_code: 'ANNEXURE_2', annexure_name: 'Annexure 2', program_id: null, program_name: null, course_id: null, course_name: null, name: 'Usual', version: 1,
  effective_from: '2026-11-13', effective_to: null, status: 'ACTIVE', notes: null, total_percentage: '100.00', batches: 3,
  items: [item(1, 'Mid-Course', '40.00', 'MID_COURSE', { date_method: 'PERCENT_OF_DURATION', date_value: '50.00' }), item(2, 'Placement', '60.00', 'PLACEMENT', { placement_threshold: '75.00' })], ...over,
});
const page = (routes: Parameters<typeof serve>[0], ...permissions: string[]) => {
  const calls = serve({
    'GET /auth/me': { data: person('Asha', 'annexure_config.view', 'milestone_config.view', ...permissions) },
    'GET /annexure-types': { data: [annexure()] },
    'GET /milestone-configs': { data: [config()] },
    ...routes,
  });
  show(<Routes><Route path="/config/annexures/:id" element={<AnnexurePage />} /><Route path="/config/milestones/:id" element={<p>The draft</p>} /></Routes>, '/config/annexures/a2');
  return calls;
};
const all = ['annexure_config.configure', 'milestone_config.configure'];

describe('an Annexure', () => {
  it('shows its milestones with what each needs, and prepares a new version to change them', async () => {
    const calls = page({ 'POST /milestone-configs/c1/new-version': { message: 'New draft version created', data: { id: 'c2' } } }, ...all);
    const table = within(await screen.findByRole('table', { name: 'Milestones of Usual, version 1' }));
    expect(table.getByText('After 50% of the duration')).toBeInTheDocument();
    /* Nothing is waited for but the placement. */
    expect(table.getByText('Only its day')).toBeInTheDocument();
    expect(table.getByText('Placement of at least 75%')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change the milestones of Usual' }));
    expect(await screen.findByText('The draft')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('/config/milestones/c2');
    expect(sent(calls, 'POST')).toHaveLength(1);
  });

  it('keeps its earlier versions within reach', async () => {
    page({ 'GET /milestone-configs': { data: [config({ id: 'c2', version: 2 }), config({ status: 'INACTIVE' })] } }, ...all);
    expect(await screen.findByText('Earlier versions (1)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Usual, version 1', hidden: true })).toHaveAttribute('href', '/config/milestones/c1');
  });

  it('offers the draft being prepared instead of another one', async () => {
    page({ 'GET /milestone-configs': { data: [config(), config({ id: 'c2', version: 2, status: 'DRAFT' })] } }, ...all);
    expect(await screen.findByRole('link', { name: 'Continue the draft' })).toHaveAttribute('href', '/config/milestones/c2');
    expect(screen.queryByRole('button', { name: /Change the milestones/ })).not.toBeInTheDocument();
  });

  it('saves its name and whether it is in use, and asks for no rules or description', async () => {
    const calls = page({ 'PATCH /annexure-types/a2': (c) => ({ message: 'Annexure type saved', data: annexure(c.body as object) }) }, ...all);
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeDisabled();
    for (const gone of ['Description', 'The first milestone must be', 'Commencement']) expect(screen.queryByLabelText(gone)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /^Active/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Annexure type saved')).toBeInTheDocument();
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ name: 'Annexure 2', is_active: false, invoice_description: '{COURSE} – Batch {BATCH} – {MILESTONE}' });
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled();
  });

  it('shows how the wording reads while it is changed', async () => {
    const calls = page({ 'PATCH /annexure-types/a2': (c) => ({ message: 'Annexure type saved', data: annexure(c.body as object) }) }, ...all);
    expect(await screen.findByText(/Full Stack Development – Batch FSD-001 – Mid-Course/)).toBeInTheDocument();
    const text = screen.getByLabelText(/Description of service/);
    await userEvent.click(text);
    await userEvent.keyboard('{End}');
    await userEvent.click(screen.getByRole('button', { name: 'Share (%)' }));
    expect(text).toHaveValue('{COURSE} – Batch {BATCH} – {MILESTONE}{PERCENTAGE}');
    expect(screen.getByText(/Mid-Course40/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Annexure type saved');
    expect(sent(calls, 'PATCH')[0]!.body).toMatchObject({ invoice_description: '{COURSE} – Batch {BATCH} – {MILESTONE}{PERCENTAGE}' });
  });

  it('can only be looked at without the permission to configure it', async () => {
    page({});
    expect(await screen.findByLabelText(/^Name/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change the milestones/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Insert a value' })).not.toBeInTheDocument();
  });
});

describe('the schedule of an Annexure', () => {
  it('is changed invoice by invoice, also counted from the invoice before', async () => {
    const calls = page({ 'POST /milestone-configs/c1/schedule': { message: 'Invoice schedule saved.', data: config({ version: 2 }) } }, ...all, 'milestone_config.activate');
    await userEvent.click(await screen.findByRole('button', { name: 'Change the schedule of Usual' }));
    const dialog = within(screen.getByRole('dialog'));
    const first = within(dialog.getByRole('region', { name: 'First invoice' }));
    const second = within(dialog.getByRole('region', { name: 'Second invoice' }));
    /* There is no invoice before the first one. */
    expect(first.queryByRole('option', { name: 'Days after the invoice before it' })).not.toBeInTheDocument();
    await userEvent.selectOptions(first.getByLabelText(/^When/), 'DAYS_FROM_START');
    const days = first.getByLabelText(/^Days after the start date/);
    await userEvent.clear(days);
    await userEvent.type(days, '14');
    expect(first.getByText('That is day 15 of the course.')).toBeInTheDocument();
    await userEvent.selectOptions(second.getByLabelText(/^When/), 'DAYS_AFTER_PREVIOUS');
    await userEvent.type(second.getByLabelText(/^Days after the invoice before it/), '30');
    await userEvent.click(dialog.getByRole('button', { name: 'Save schedule' }));
    expect(await screen.findByText('Invoice schedule saved.')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toMatchObject({
      items: [
        { sequence: 1, date_method: 'DAYS_FROM_START', date_value: '14', fixed_date: null },
        { sequence: 2, date_method: 'DAYS_AFTER_PREVIOUS', date_value: '30', fixed_date: null },
      ],
    });
  });

  it('shows what the server refuses at the invoice it is about', async () => {
    page({ 'POST /milestone-configs/c1/schedule': refused(422, 'Validation failed', [{ field: 'body.items.1.date_value', message: 'Enter the days' }]) }, ...all, 'milestone_config.activate');
    await userEvent.click(await screen.findByRole('button', { name: 'Change the schedule of Usual' }));
    const second = within(screen.getByRole('region', { name: 'Second invoice' }));
    await userEvent.selectOptions(second.getByLabelText(/^When/), 'DAYS_FROM_END');
    await userEvent.click(screen.getByRole('button', { name: 'Save schedule' }));
    expect(await second.findByText('Enter the days')).toBeInTheDocument();
  });
});

describe('automatic invoices', () => {
  it('are switched on with the mail IDs they go to, after asking about those that are ready', async () => {
    const calls = page({ 'GET /annexure-types': { data: [annexure({ ready_milestones: 2 })], meta: { mail_configured: false } }, 'PATCH /annexure-types/a2': (c) => ({ message: 'Annexure type saved', data: annexure(c.body as object) }) }, ...all);
    await userEvent.click(await screen.findByLabelText('Issue the invoices of this Annexure automatically'));
    expect(screen.getByText(/No mail server is set up on the server yet/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Mail the invoices to'), 'accounts@example.test; head@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(sent(calls, 'PATCH')).toHaveLength(0);
    const ask = screen.getByRole('alertdialog');
    expect(ask).toHaveTextContent('2 invoices are ready now and will be issued within a minute and mailed to accounts@example.test, head@example.test');
    await userEvent.click(within(ask).getByRole('button', { name: 'Switch on' }));
    expect(await screen.findByText('Annexure type saved')).toBeInTheDocument();
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ auto_invoice: true, invoice_mail_to: ['accounts@example.test', 'head@example.test'], reminder_days: 7 });
    expect(screen.getByText('Automatic')).toBeInTheDocument();
  });
});

describe('the Annexure types', () => {
  it('can be added to by a name alone', async () => {
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'annexure_config.view', 'annexure_config.configure') },
      'GET /annexure-types': { data: [annexure({ id: 'a1', name: 'Annexure 1' }), annexure()] },
      'POST /annexure-types': { status: 201, message: 'Annexure added', data: annexure({ id: 'a3', name: 'Annexure 3' }) },
    });
    show(<Routes><Route path="/config/annexures" element={<AnnexuresPage />} /><Route path="/config/annexures/:id" element={<p>The new one</p>} /></Routes>, '/config/annexures');
    await userEvent.click(await screen.findByRole('button', { name: 'New Annexure' }));
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Annexure 3');
    await userEvent.click(screen.getByRole('button', { name: 'Add Annexure' }));
    expect(await screen.findByText('The new one')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ name: 'Annexure 3' });
  });
});

describe('Edit and Delete of the Annexure types', () => {
  const list = (...permissions: string[]) => {
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'annexure_config.view', ...permissions) },
      'GET /annexure-types': { data: [annexure({ delete_problem: 'Batches use it, or have used it.' }), annexure({ id: 'a3', name: 'Annexure 3', batches: 0 })] },
      'DELETE /annexure-types/a3': { message: 'Annexure deleted' },
    });
    show(<AnnexuresPage />, '/config/annexures');
    return calls;
  };
  it('deletes an unused one after a question, and loads the list again', async () => {
    const calls = list('annexure_config.configure', 'annexure_config.delete');
    expect(await screen.findByRole('link', { name: 'Edit Annexure 3' })).toHaveAttribute('href', '/config/annexures/a3');
    await userEvent.click(screen.getByRole('button', { name: 'Delete Annexure 3' }));
    expect(sent(calls, 'DELETE')).toHaveLength(0);
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete Annexure' }));
    expect(await screen.findByText('Annexure deleted')).toBeInTheDocument();
    expect(sent(calls, 'DELETE', '/annexure-types/a3')).toHaveLength(1);
    expect(sent(calls, 'GET', '/annexure-types').length).toBeGreaterThan(1);
  });
  it('says why one in use cannot be deleted', async () => {
    const calls = list('annexure_config.configure', 'annexure_config.delete');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Annexure 2' }));
    const dialog = within(screen.getByRole('alertdialog', { name: 'Annexure 2 cannot be deleted' }));
    expect(dialog.getByText('Batches use it, or have used it.')).toBeInTheDocument();
    expect(dialog.getByText(/switch it off instead/)).toBeInTheDocument();
    await userEvent.click(dialog.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(sent(calls, 'DELETE')).toHaveLength(0);
  });
  it('offers only View without the permissions', async () => {
    list();
    expect(await screen.findByRole('link', { name: 'View Annexure 3' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
  });
});

describe('a refusal with reasons that are not about a field', () => {
  it('shows its message and every reason', () => {
    const error = new ApiError('This milestone cannot be invoiced yet', 409, 'X', [{ message: 'The batch is not approved' }, { message: 'Document missing: Evidence' }]);
    expect(error.fields()).toEqual({ '#1': 'The batch is not approved', '#2': 'Document missing: Evidence' });
    serve({ 'GET /auth/me': { data: person('Asha') } });
    show(<Failure error={error} />);
    return screen.findByText('Document missing: Evidence').then(() => expect(screen.getByRole('alert')).toHaveTextContent('This milestone cannot be invoiced yet'));
  });
});
