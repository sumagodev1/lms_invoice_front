import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api';
import { Failure } from '../src/components/ui';
import { AnnexurePage, AnnexuresPage } from '../src/pages/annexures';
import { person, refused, sent, serve, show } from './server';

const rules = {
  milestone_types: { MID_COURSE: ['MID_COURSE'], COMPLETION: ['COMPLETION'], ASSESSMENT: ['ASSESSMENT'], PLACEMENT: ['PLACEMENT'], CUSTOM: [] },
  first_milestone: null,
  placement_last: true,
};
const annexure = (change: object = {}) => ({
  id: 'a2', code: 'ANNEXURE_2', name: 'Annexure 2', description: null, workflow: 'ANNEXURE_2', is_active: true, rules, invoice_description: '{COURSE} – Batch {BATCH} – {MILESTONE}', active_milestone_sets: 1, batches: 3,
  auto_invoice: false, invoice_mail_to: [], reminder_days: 7, ready_milestones: 0, ...change,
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
    /* Nothing is verified before an invoice, but for the placement. */
    expect(table.getByText('Only its day')).toBeInTheDocument();
    expect(table.getByText('Placement verified')).toBeInTheDocument();
    expect(table.getByText('Placement of at least 75%')).toBeInTheDocument();
    expect(screen.getByText(/Invoices do not wait for these verifications now/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change the milestones of Usual' }));
    expect(await screen.findByText('The draft')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('/config/milestones/c2');
    expect(sent(calls, 'POST')).toHaveLength(1);
  });

  it('says which verifications are waited for, when the settings ask for them', async () => {
    page({ 'GET /settings': { data: { invoice_needs_verification: true } } }, ...all);
    expect(await screen.findByText('Mid-course verified')).toBeInTheDocument();
    expect(screen.queryByText(/Invoices do not wait for these verifications now/)).not.toBeInTheDocument();
  });

  it('offers the draft being prepared instead of another one', async () => {
    page({ 'GET /milestone-configs': { data: [config(), config({ id: 'c2', version: 2, status: 'DRAFT' })] } }, ...all);
    expect(await screen.findByRole('link', { name: 'Continue the draft' })).toHaveAttribute('href', '/config/milestones/c2');
    expect(screen.queryByRole('button', { name: /Change the milestones/ })).not.toBeInTheDocument();
  });

  it('saves the rules that were changed, in their usual order', async () => {
    const calls = page({ 'PATCH /annexure-types/a2': (c) => ({ message: 'Annexure type saved', data: annexure(c.body as object) }) }, ...all);
    const save = await screen.findByRole('button', { name: 'Saved' });
    expect(save).toBeDisabled();
    expect(screen.getByLabelText('Placement needs: Placement')).toBeDisabled();
    expect(screen.getByLabelText('Commencement needs: Commencement')).toBeDisabled();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Commencement' }));
    expect(screen.getByLabelText('Commencement needs: Commencement')).toBeChecked();
    await userEvent.click(screen.getByLabelText('Assessment needs: Attendance'));
    await userEvent.selectOptions(screen.getByLabelText('The first milestone must be'), 'Commencement');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Annexure type saved')).toBeInTheDocument();
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({
      name: 'Annexure 2', description: null, is_active: true, invoice_description: '{COURSE} – Batch {BATCH} – {MILESTONE}',
      rules: { milestone_types: { COMMENCEMENT: ['COMMENCEMENT'], ...rules.milestone_types, ASSESSMENT: ['ASSESSMENT', 'ATTENDANCE'] }, first_milestone: 'COMMENCEMENT', placement_last: true },
    });
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled();
  });

  it('shows how the wording reads, and sends only what is not a rule when no rule changed', async () => {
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
    expect(sent(calls, 'PATCH')[0]!.body).not.toHaveProperty('rules');
  });

  it('says which milestone configuration does not fit the rules', async () => {
    page({ 'PATCH /annexure-types/a2': refused(422, 'An active milestone configuration does not fit these rules.', [{ message: '"Usual" version 1: M1: the condition type "mid-course" is not used by Annexure 2' }]) }, ...all);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Mid-course' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByText(/An active milestone configuration does not fit these rules/);
    expect(within(alert.closest('[role=alert]') as HTMLElement).getByText(/"Usual" version 1: M1/)).toBeInTheDocument();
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
  it('can be added to, also as a copy', async () => {
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'annexure_config.view', 'annexure_config.configure') },
      'GET /annexure-types': { data: [annexure({ id: 'a1', name: 'Annexure 1' }), annexure()] },
      'POST /annexure-types': { status: 201, message: 'Annexure added', data: annexure({ id: 'a3', name: 'Annexure 3' }) },
    });
    show(<Routes><Route path="/config/annexures" element={<AnnexuresPage />} /><Route path="/config/annexures/:id" element={<p>The new one</p>} /></Routes>, '/config/annexures');
    await userEvent.click(await screen.findByRole('button', { name: 'New Annexure' }));
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Annexure 3');
    await userEvent.selectOptions(screen.getByLabelText('Start from'), 'A copy of Annexure 1');
    await userEvent.click(screen.getByRole('button', { name: 'Add Annexure' }));
    expect(await screen.findByText('The new one')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ name: 'Annexure 3', description: null, copy_from: 'a1' });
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
