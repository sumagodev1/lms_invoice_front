import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { token } from '../src/api';
import { InvoiceSheet } from '../src/components/invoice-sheet';
import { InvoicePage } from '../src/pages/invoices';
import { BatchEdit } from '../src/pages/batches';
import { LobbyPage } from '../src/pages/lobby';
import { NotificationsPage } from '../src/pages/notifications';
import type { InvoiceContent } from '../src/types';
import { person, refused, sent, serve, show } from './server';

const waiting = (over: object = {}) => ({
  id: 'b1', status: 'DRAFT', name: 'IPP batch 1', program_id: 'p1', program_name: 'Internship Program', course_id: 'c1', course_name: 'Web Development', annexure_type_id: null, annexure_name: null,
  batch_quantity: 30, approved_quantity: 28, start_date: '2027-01-01', end_date: '2027-03-31', external_code: 'IPP-B-0001', external_course: { id: 'x1', code: 'WEB', name: 'Web Development' }, centre_name: 'Sample Centre',
  district_name: null, external_started_at: '2026-12-30T05:40:12.000Z', external_ended_at: null, state: 'WAITING', waiting_from: '2026-12-20', configured: null, needs: [{ code: 'ANNEXURE', text: 'Choose the Annexure of this course and enter its fee' }],
  engagement_order: 'TEST/WO/01 dated 01/12/2026', client_engagement_order: null, suggested_engagement_order: null, suggested_from: null, ...over,
});
const invoicer = person('Asha', 'batches.view', 'batches.edit', 'financial_config.view', 'financial_config.configure', 'financial_config.activate', 'annexure_config.view', 'masters.view', 'masters.create');
const item = (sequence: number, name: string, percentage: string, date_method: string, date_value: string | null = null) => ({ sequence, code: `M${sequence}`, name, percentage, date_method, date_value });
const terms = { id: 's1', annexure_type_id: 'a3', annexure_name: 'Annexure 3', program_id: null, course_id: null, effective_from: '2026-11-13', effective_to: null, status: 'ACTIVE', items: [item(1, 'First day', '50.00', 'START_DATE'), item(2, 'Fifteenth day', '40.00', 'DAYS_FROM_START', '14.00'), item(3, 'Placement', '10.00', 'DAYS_FROM_END', '90.00')] };

const STARTED = 'IPP batch 1 is configured and has started its milestones.';

describe('the courses that have started', () => {
  it('say what is missing, and are configured in one step that starts them', async () => {
    let rows = [waiting(), waiting({ id: 'b2', name: 'IPP batch 2', start_date: '2026-12-20' })];
    const calls = serve({
      'GET /auth/me': { data: invoicer },
      'GET /lobby': () => ({ data: rows }),
      'GET /lobby/count': () => ({ data: { waiting: rows.length, configured: 1 } }),
      'GET /annexure-types': { data: [{ id: 'a3', name: 'Annexure 3', is_active: true }, { id: 'a9', name: 'Old one', is_active: false }] },
      'GET /milestone-configs': { data: [terms] },
      'GET /financial-configs': { data: [] },
      'POST /financial-configs': { status: 201, data: { id: 'f1' } },
      'POST /financial-configs/f1/activate': { message: 'Configuration activated.' },
      'POST /lobby/b1/configure': () => {
        rows = rows.slice(1);
        return { message: STARTED };
      },
    });
    show(<LobbyPage />);
    expect(await screen.findByRole('tab', { name: 'To configure (2)' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' }));
    const dialog = within(screen.getByRole('dialog'));
    /* The fee must cover the earliest batch of the course. */
    expect(dialog.getByLabelText(/^In force from/)).toHaveValue('2026-12-20');
    expect(dialog.queryByRole('option', { name: 'Old one' })).not.toBeInTheDocument();
    /* Filled in, to keep or change. */
    expect(dialog.getByLabelText(/^Pricing/)).toHaveValue('PER_CANDIDATE');
    expect(dialog.getByLabelText(/^GST treatment/)).toHaveValue('TAXABLE');
    await userEvent.selectOptions(dialog.getByLabelText(/^GST treatment/), 'EXEMPT');
    expect(dialog.queryByLabelText(/^GST percentage/)).not.toBeInTheDocument();
    await userEvent.selectOptions(dialog.getByLabelText(/^GST treatment/), 'TAXABLE');
    await waitFor(() => expect(dialog.getByRole('option', { name: 'Annexure 3' })).toBeInTheDocument());
    await userEvent.selectOptions(dialog.getByLabelText(/^Annexure/), 'Annexure 3');
    const plan = within(await dialog.findByRole('table', { name: 'Payment terms of Annexure 3' }));
    expect(plan.getByText('40%')).toBeInTheDocument();
    expect(plan.getByText('14 days after the start date (day 15)')).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText(/^Course fee per student/), '10000');
    expect(dialog.getByLabelText(/^GST percentage/)).toHaveValue('18');
    await userEvent.click(dialog.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText(STARTED)).toBeInTheDocument();
    /* The other batch of the course waits for its own. */
    expect(await screen.findByRole('tab', { name: 'To configure (1)' })).toBeInTheDocument();
    expect(sent(calls, 'POST', '/financial-configs')[0]!.body).toEqual({
      course_id: 'c1', annexure_type_id: 'a3', fee_per_student: '10000', pricing_method: 'PER_CANDIDATE', billing_units: null, tax_treatment: 'TAXABLE', gst_rate: '18', fee_includes_gst: false, milestone_config_set_id: null,
      effective_from: '2026-12-20', effective_to: null,
    });
    expect(screen.getByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 2' })).toBeInTheDocument();
  });

  it('say why none is here: not taken over yet, asked only from a day on, a failed call, or nothing connected', async () => {
    const config = { id: 'k1', name: 'IPP', is_enabled: true, request_params: {}, last_status: 'OK', last_checked_at: '2026-12-19T10:00:00.000Z', last_error: null, last_synced_at: null };
    const look = async (configs: object[], text: RegExp) => {
      serve({ 'GET /auth/me': { data: person('Asha', 'batches.view', 'api_config.view') }, 'GET /lobby': { data: [] }, 'GET /lobby/count': { data: { waiting: 0, configured: 0 } }, 'GET /api-configs': { data: configs } });
      const { unmount } = show(<LobbyPage />);
      expect(await screen.findByText(text)).toBeInTheDocument();
      unmount();
    };
    await look([config], /^IPP is connected and has answered, but its batches have not been taken over yet\./);
    await look([{ ...config, is_enabled: false }], /not been taken over yet: the synchronization is off\./);
    await look([{ ...config, last_synced_at: config.last_checked_at, request_params: { started_from: '2026-12-19' } }], /Only batches that start on 19\/12\/2026 or later are asked for\./);
    await look([{ ...config, last_status: 'FAILED', last_error: 'The API refused the token' }], /failed: The API refused the token\./);
    await look([], /^No other system is connected/);
  });

  it('are configured with the full form: the batch, the pricing, the dates, other payment terms', async () => {
    const other = { ...terms, id: 's2', name: 'Two halves', version: 1, items: [item(1, 'First half', '50.00', 'START_DATE'), item(2, 'Second half', '50.00', 'END_DATE')] };
    const calls = serve({
      'GET /auth/me': { data: invoicer },
      'GET /lobby': { data: [waiting({ engagement_order: null, client_engagement_order: 'TEST/WO/01 dated 01/12/2026', suggested_engagement_order: 'TEST/WO/01 dated 01/12/2026', suggested_from: 'CLIENT' })] },
      'GET /lobby/count': { data: { waiting: 1, configured: 0 } },
      'GET /courses/c1': { data: { id: 'c1', program_id: 'p1' } },
      'PATCH /batches/b1': { message: 'Batch updated' },
      'GET /annexure-types': { data: [{ id: 'a3', name: 'Annexure 3', is_active: true }] },
      'GET /financial-configs': { data: [] },
      'GET /milestone-configs': { data: [{ ...terms, name: 'Usual', version: 1 }, other, { ...other, id: 's3', name: 'Not ready', status: 'DRAFT' }] },
      'POST /financial-configs': { status: 201, data: { id: 'f1' } },
      'POST /financial-configs/f1/activate': { message: 'Configuration activated.' },
      'POST /lobby/b1/configure': { message: STARTED },
    });
    show(<LobbyPage />);
    /* What the next step is is said on the page. */
    expect(await screen.findByText(/the Annexure, fee and engagement order, asked for every batch/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' }));
    const dialog = within(screen.getByRole('dialog'));
    for (const fact of ['Internship Program', 'Sample Centre', '01/01/2027 to 31/03/2027', '28']) expect(dialog.getByText(fact)).toBeInTheDocument();
    /* The engagement order of the client, filled in, to keep or change for this batch. */
    const order = dialog.getByLabelText(/^Engagement Order/);
    expect(order).toHaveValue('TEST/WO/01 dated 01/12/2026');
    await userEvent.clear(order);
    await userEvent.type(order, 'TEST/WO/02 dated 05/12/2026');
    await waitFor(() => expect(dialog.getByRole('option', { name: 'Annexure 3' })).toBeInTheDocument());
    await userEvent.selectOptions(dialog.getByLabelText(/^Annexure/), 'Annexure 3');
    expect(await dialog.findByText('Fifteenth day')).toBeInTheDocument();
    await userEvent.selectOptions(dialog.getByLabelText(/^Pricing/), 'PER_MONTH');
    await userEvent.type(dialog.getByLabelText(/^Course fee per student per month/), '2000');
    await userEvent.type(dialog.getByLabelText(/^Months billed per student/), '3');
    await userEvent.selectOptions(dialog.getByLabelText(/^GST treatment/), 'EXEMPT');
    /* A draft cannot be put in force at once. */
    expect(dialog.queryByRole('option', { name: /Not ready/ })).not.toBeInTheDocument();
    await userEvent.selectOptions(dialog.getByLabelText(/^Milestone configuration/), 's2');
    expect(await dialog.findByText('Second half')).toBeInTheDocument();
    expect(dialog.queryByText('Fifteenth day')).not.toBeInTheDocument();
    /* Nobody asked for these. */
    for (const gone of [/^Notes/, /^Bid reference/]) expect(dialog.queryByLabelText(gone)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText(STARTED)).toBeInTheDocument();
    expect(sent(calls, 'POST', '/financial-configs')[0]!.body).toEqual({
      course_id: 'c1', annexure_type_id: 'a3', fee_per_student: '2000', pricing_method: 'PER_MONTH', billing_units: '3', tax_treatment: 'EXEMPT', gst_rate: '0', fee_includes_gst: false, milestone_config_set_id: 's2',
      effective_from: '2026-12-20', effective_to: null,
    });
    expect(sent(calls, 'PATCH', '/batches/b1').map((c) => c.body)).toEqual([{ engagement_order: 'TEST/WO/02 dated 05/12/2026' }]);
  });

  it('need an engagement order: filled in from the last batch when the client has none, and never left empty', async () => {
    let row = waiting({ engagement_order: null, suggested_engagement_order: 'TEST/WO/03 dated 10/12/2026', suggested_from: 'LAST_BATCH' });
    const calls = serve({
      'GET /auth/me': { data: invoicer },
      'GET /lobby': () => ({ data: [row] }),
      'GET /annexure-types': { data: [{ id: 'a3', name: 'Annexure 3', is_active: true }] },
      'GET /financial-configs': { data: [] },
      'GET /milestone-configs': { data: [terms] },
      'PATCH /batches/b1': { message: 'Batch updated' },
      'POST /financial-configs': { status: 201, data: { id: 'f1' } },
      'POST /financial-configs/f1/activate': { message: 'Configuration activated.' },
      'POST /lobby/b1/configure': { message: STARTED },
    });
    const { unmount } = show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' }));
    let dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText(/^Engagement Order/)).toHaveValue('TEST/WO/03 dated 10/12/2026');
    expect(dialog.getByText(/Filled in from the last batch configured/)).toBeInTheDocument();
    unmount();
    /* Nothing entered anywhere yet: it is asked for, and the course is not configured without it. */
    row = waiting({ engagement_order: null });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' }));
    dialog = within(screen.getByRole('dialog'));
    const order = dialog.getByLabelText(/^Engagement Order/);
    expect(order).toHaveValue('');
    expect(order).toHaveAttribute('aria-required', 'true');
    await waitFor(() => expect(dialog.getByRole('option', { name: 'Annexure 3' })).toBeInTheDocument());
    await userEvent.selectOptions(dialog.getByLabelText(/^Annexure/), 'Annexure 3');
    await userEvent.type(dialog.getByLabelText(/^Course fee per student/), '10000');
    expect(dialog.getByLabelText(/^GST percentage/)).toHaveValue('18');
    await userEvent.click(dialog.getByRole('button', { name: 'Save and start' }));
    expect(await dialog.findByText('Enter the engagement order: it is printed on the invoices of this batch')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/financial-configs')).toHaveLength(0);
    await userEvent.type(order, 'TEST/WO/04 dated 11/12/2026');
    await userEvent.click(dialog.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText(STARTED)).toBeInTheDocument();
    expect(sent(calls, 'PATCH', '/batches/b1').map((c) => c.body)).toEqual([{ engagement_order: 'TEST/WO/04 dated 11/12/2026' }]);
  });

  it('are configured one by one: each is asked for its Annexure and fee, also when its course has them', async () => {
    const CONFIGURE = { code: 'CONFIGURE', text: 'Configure this batch: its Annexure and fee' };
    const fee = { id: 'f1', course_id: 'c1', annexure_type_id: 'a3', annexure_name: 'Annexure 3', version: 1, fee_per_student: '10000.00', fee_includes_gst: false, pricing_method: 'PER_CANDIDATE', billing_units: null, tax_treatment: 'TAXABLE', gst_rate: '18.00', milestone_config_set_id: null, milestone_config_name: null, bid_reference: 'BID/TEST/1', effective_from: '2026-11-13', effective_to: null, status: 'ACTIVE' };
    const calls = serve({
      'GET /auth/me': { data: invoicer },
      'GET /lobby': { data: [waiting({ annexure_type_id: 'a3', needs: [CONFIGURE] })] },
      'GET /annexure-types': { data: [{ id: 'a3', name: 'Annexure 3', is_active: true }] },
      'GET /financial-configs': { data: [fee] },
      'GET /milestone-configs': { data: [terms] },
      'POST /lobby/b1/configure': { message: 'IPP batch 1 is configured and has started its milestones.' },
    });
    show(<LobbyPage />);
    expect(await screen.findByText(CONFIGURE.text)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('heading', { name: 'Configure IPP-B-0001 · IPP batch 1' })).toBeInTheDocument();
    expect(dialog.getByText(/Save and start configures IPP-B-0001 · IPP batch 1 alone/)).toBeInTheDocument();
    /* Asked, not filled in; the fee of the course is only said. */
    expect(await dialog.findByText(/^Now for Web Development: Annexure 3, .*10,000/)).toBeInTheDocument();
    expect(dialog.getByText(/The fee entered here is for this batch only/)).toBeInTheDocument();
    expect(dialog.getByLabelText(/^Annexure/)).toHaveValue('');
    expect(dialog.getByLabelText(/^Course fee per student/)).toHaveValue('');
    expect(dialog.getByLabelText(/^Milestone configuration/)).toBeInTheDocument();
    /* A fee of one batch has no dates. */
    expect(dialog.queryByLabelText(/^In force from/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Save and start' }));
    expect(await dialog.findByText('Enter the course fee')).toBeInTheDocument();
    expect(sent(calls, 'POST')).toHaveLength(0);
    await userEvent.selectOptions(dialog.getByLabelText(/^Annexure/), 'Annexure 3');
    await userEvent.type(dialog.getByLabelText(/^Course fee per student/), '12000');
    await userEvent.click(dialog.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText('IPP batch 1 is configured and has started its milestones.')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/financial-configs')).toHaveLength(0);
    expect(sent(calls, 'POST', '/lobby/b1/configure').map((c) => c.body)).toEqual([
      { annexure_type_id: 'a3', fee: { fee_per_student: '12000', fee_includes_gst: false, pricing_method: 'PER_CANDIDATE', billing_units: null, tax_treatment: 'TAXABLE', gst_rate: '18', milestone_config_set_id: null } },
    ]);
    expect(sent(calls, 'PATCH')).toHaveLength(0);
  });

  it('configure one batch alone also when its course gets its first fee', async () => {
    const calls = serve({
      'GET /auth/me': { data: invoicer },
      'GET /lobby': { data: [waiting()] },
      'GET /annexure-types': { data: [{ id: 'a3', name: 'Annexure 3', is_active: true }] },
      'GET /financial-configs': { data: [] },
      'GET /milestone-configs': { data: [terms] },
      'POST /financial-configs': { status: 201, data: { id: 'f1' } },
      'POST /financial-configs/f1/activate': { message: 'Configuration activated.' },
      'POST /lobby/b1/configure': { message: 'IPP batch 1 is configured and has started its milestones.' },
    });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' }));
    const dialog = within(screen.getByRole('dialog'));
    await waitFor(() => expect(dialog.getByRole('option', { name: 'Annexure 3' })).toBeInTheDocument());
    await userEvent.selectOptions(dialog.getByLabelText(/^Annexure/), 'Annexure 3');
    await userEvent.type(dialog.getByLabelText(/^Course fee per student/), '10000');
    expect(dialog.getByLabelText(/^GST percentage/)).toHaveValue('18');
    await userEvent.click(dialog.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText('IPP batch 1 is configured and has started its milestones.')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/financial-configs', '/financial-configs/f1/activate', '/lobby/b1/configure']);
  });

  it('leave no draft behind when the fee cannot be put in force', async () => {
    const calls = serve({
      'GET /auth/me': { data: invoicer },
      'GET /lobby': { data: [waiting()] },
      'GET /annexure-types': { data: [{ id: 'a3', name: 'Annexure 3', is_active: true }] },
      'GET /financial-configs': { data: [{ id: 'f0', annexure_type_id: 'a3', effective_from: '2027-02-01' }] },
      'POST /financial-configs': { status: 201, data: { id: 'f1' } },
      'POST /financial-configs/f1/activate': { status: 409, message: 'Another version covers these dates' },
      'DELETE /financial-configs/f1': { message: 'Draft deleted' },
    });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Annexure 3' })).toBeInTheDocument());
    await userEvent.selectOptions(screen.getByLabelText(/^Annexure/), 'Annexure 3');
    expect(await screen.findByText(/has no payment terms in force on 01\/01\/2027/)).toBeInTheDocument();
    expect(screen.getByText('Empty: until 31/01/2027, because from the next day the fee already entered applies.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Course fee per student/), '10000');
    await userEvent.click(screen.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText('Another version covers these dates')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/financial-configs')[0]!.body).toMatchObject({ effective_to: '2027-01-31' });
    expect(sent(calls, 'DELETE')).toHaveLength(1);
  });

  it('never ask which course is meant: only a course the other system does not name is chosen on the batch', async () => {
    serve({ 'GET /auth/me': { data: invoicer }, 'GET /lobby': { data: [waiting({ course_id: null, course_name: null, external_course: null, needs: [{ code: 'COURSE', text: 'Choose the course' }] })] } });
    show(<LobbyPage />);
    expect(await screen.findByRole('link', { name: 'Choose course: IPP-B-0001 · IPP batch 1' })).toHaveAttribute('href', '/batches/b1/edit');
    expect(screen.queryByText(/Confirm course/)).not.toBeInTheDocument();
  });

  it('only show what waits to someone who may not configure it', async () => {
    serve({ 'GET /auth/me': { data: person('Ravi', 'batches.view') }, 'GET /lobby': { data: [waiting()] } });
    show(<LobbyPage />);
    expect(await screen.findByText('Waits for someone who may do this.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Configure/ })).not.toBeInTheDocument();
  });

  it('wait for the other system when it has not given the number of students; nobody can type it here', async () => {
    const b = waiting({ approved_quantity: null, students_from: 'IPP', needs: [{ code: 'STUDENTS', text: 'IPP has not given the number of students yet' }], field_sources: {}, conflicts: [] });
    serve({ 'GET /auth/me': { data: invoicer }, 'GET /lobby': { data: [b] }, 'GET /batches/b1': { data: b } });
    show(<LobbyPage />);
    expect(await screen.findByText('IPP has not given the number of students yet')).toBeInTheDocument();
    expect(screen.getByText('Comes by itself with the next answer.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Configure/ })).not.toBeInTheDocument();
  });

  it('keep the number of students of the other system on the batch form', async () => {
    const b = waiting({ status: 'APPROVED', students_from: 'IPP', annexure_type_id: 'a3', annexure_name: 'Annexure 3', field_sources: { approved_quantity: 'API' }, conflicts: [] });
    serve({ 'GET /auth/me': { data: invoicer }, 'GET /batches/b1': { data: b } });
    show(<Routes><Route path="/batches/:id/edit" element={<BatchEdit />} /></Routes>, '/batches/b1/edit');
    const field = await screen.findByLabelText(/^Approved candidates/);
    expect(field).toHaveValue('28');
    expect(field).toBeDisabled();
    expect(screen.getByText(/^Kept in IPP: a change there comes here by itself/)).toBeInTheDocument();
  });
});

describe('a batch that is already configured', () => {
  const FEE = { fee_per_student: '10000.00', fee_includes_gst: false, tax_treatment: 'TAXABLE', gst_rate: '18.00', pricing_method: 'PER_CANDIDATE', billing_units: null };
  const ms = (code: string, status: string) => ({ id: code, code, name: code, percentage: '50.00', status, invoiced: status !== 'NOT_DUE', expected_date: null, invoice_quantity: 28, eligibility_condition: '', blockers: [], can_generate: false, not_eligible: false, not_eligible_reason: null });
  const item = (sequence: number, name: string, percentage: string, date_method: string) => ({ sequence, code: `M${sequence}`, name, percentage, date_method, date_value: null, fixed_date: null });
  const set = (status = 'NOT_DUE') => {
    const milestones = [ms('M1', status), ms('M2', 'NOT_DUE')];
    const row = waiting({ status: 'APPROVED', state: 'CONFIGURED', annexure_type_id: 'a1', annexure_name: 'Annexure 1', needs: [], configured: { revision: 1, at: '2026-12-19T08:00:00.000Z', by: null, annexure_name: 'Annexure 1', ...FEE, milestones } });
    const full = { ...row, milestones, invoices: status === 'NOT_DUE' ? [] : [{ id: 'i1', invoice_number: 'INV/1', milestone_code: 'M1', has_payment: false }], conflicts: [], field_sources: {}, purchase_orders: [{ id: 'po1', po_number: 'PO/1', status: 'ISSUED' }], snapshot: { revision: 1, reason: null, created_at: '2026-12-19T08:00:00.000Z', terms: { financial: { ...FEE, version: 1, bid_reference: null }, milestone_set: { name: 'Default', version: 1 }, milestones: [item(1, 'First half', '50.00', 'START_DATE'), item(2, 'Second half', '50.00', 'END_DATE')] } } };
    return { row, full };
  };
  const fee = (id: string, annexure_type_id: string, over: object = {}) => ({ id, annexure_type_id, effective_from: '2026-11-13', effective_to: null, bid_reference: null, ...FEE, ...over });
  const routes = (s: ReturnType<typeof set>) => ({
    'GET /auth/me': { data: invoicer },
    'GET /lobby': { data: [waiting({ id: 'b0', name: 'IPP batch 0' }), s.row] },
    'GET /lobby/count': { data: { waiting: 1, configured: 1 } },
    'GET /batches/b1': { data: s.full },
    'GET /annexure-types': { data: [{ id: 'a1', name: 'Annexure 1', is_active: true }, { id: 'a2', name: 'Annexure 2', is_active: true }, { id: 'a3', name: 'Annexure 3', is_active: true }] },
    'GET /financial-configs': { data: [fee('f1', 'a1'), fee('f2', 'a2', { fee_per_student: '11800.00', fee_includes_gst: true })] },
  });

  it('is listed as configured next to the ones to configure, and says so before anything can be changed', async () => {
    const calls = serve({ ...routes(set()), 'POST /batches/b1/revise-terms': { message: 'Configuration of the batch changed.' } });
    show(<LobbyPage />);
    const row = within((await screen.findByRole('link', { name: 'IPP-B-0001 · IPP batch 1' })).closest('tr')!);
    expect(screen.getByText(/already configured can still be changed, with a reason/)).toBeInTheDocument();
    /* Marked under Next step, where the others have their button. */
    expect(within(row.getAllByRole('cell').at(-1)!).getByText('Already configured')).toBeInTheDocument();
    expect(row.getByText('Annexure 1, ₹10,000.00 per student, GST 18% extra')).toBeInTheDocument();
    expect(row.getByText('Since 19/12/2026, 13:30 by the system')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configure: IPP-B-0001 · IPP batch 0' })).toBeInTheDocument();

    await userEvent.click(row.getByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
    let dialog = within(screen.getByRole('alertdialog', { name: 'The invoice for this batch is already configured' }));
    expect(await dialog.findByText('No invoice has been issued yet, so a change applies to all of them.')).toBeInTheDocument();
    expect(dialog.getByText(/^Purchase order PO\/1 was made on the present terms/)).toBeInTheDocument();
    expect(dialog.queryByRole('textbox')).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep it as it is' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(sent(calls, 'POST')).toHaveLength(0);

    /* Another Annexure brings the fee the course has under it. */
    await userEvent.click(row.getByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Change it anyway' }));
    dialog = within(await screen.findByRole('dialog', { name: 'Change the configuration of IPP-B-0001 · IPP batch 1' }));
    expect(dialog.getByLabelText(/^Course fee per student/)).toHaveValue('10000.00');
    await waitFor(() => expect(dialog.getByRole('option', { name: 'Annexure 2' })).toBeInTheDocument());
    await userEvent.selectOptions(dialog.getByLabelText(/^Annexure/), 'Annexure 2');
    expect(dialog.getByLabelText(/^Course fee per student/)).toHaveValue('11800.00');
    expect(dialog.getByLabelText(/includes GST/)).toBeChecked();
    expect(dialog.queryByText(/^This fee is for this batch only/)).not.toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'Wrong Annexure chosen');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    expect(await screen.findByText('Configuration of the batch changed.')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'Wrong Annexure chosen', annexure_type_id: 'a2' });
  });

  it('keeps its payment terms with a new fee; the newest of the Annexure only when ticked', async () => {
    const s = set();
    Object.assign(s.full, { newest_terms: { milestone_set: { name: 'Default', version: 2 }, milestones: [item(1, 'All at the end', '100.00', 'END_DATE')] } });
    const calls = serve({ ...routes(s), 'POST /batches/b1/revise-terms': { message: 'Configuration of the batch changed.' } });
    show(<LobbyPage />);
    const open = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Change it anyway' }));
      const d = within(await screen.findByRole('dialog'));
      await userEvent.type(d.getByLabelText(/^Reason for the change/), 'New rate');
      return d;
    };
    let d = await open();
    const terms = () => within(d.getByRole('table', { name: 'Payment terms of this batch' }));
    expect(terms().getByText('First half')).toBeInTheDocument();
    await userEvent.clear(d.getByLabelText(/^Course fee per student/));
    await userEvent.type(d.getByLabelText(/^Course fee per student/), '12000');
    await userEvent.click(d.getByRole('button', { name: 'Change configuration' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1));
    expect(sent(calls, 'POST')[0]!.body).not.toHaveProperty('newest_terms');
    d = await open();
    await userEvent.click(d.getByLabelText('Use the newest payment terms of the Annexure'));
    expect(terms().getByText('All at the end')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Change configuration' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(2));
    expect(sent(calls, 'POST')[1]!.body).toEqual({ reason: 'New rate', newest_terms: true });
  }, 20000);

  it('takes another fee, saying that it is of this batch only; the Annexure is fixed once there is an invoice', async () => {
    const calls = serve({ ...routes(set('GENERATED')), 'POST /batches/b1/revise-terms': refused(422, 'Validation failed', [{ field: 'body.fee.fee_per_student', message: 'Per student course fee must be more than 0' }]) });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
    expect(await screen.findByText('M1 is invoiced and stays as issued. A change of the fee applies only to M2.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change it anyway' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Change the configuration of IPP-B-0001 · IPP batch 1' }));
    expect(dialog.getByLabelText(/^Annexure/)).toBeDisabled();
    const amount = dialog.getByLabelText(/^Course fee per student/);
    await userEvent.clear(amount);
    /* The same amount, written differently, is no new fee. */
    await userEvent.type(amount, '10000');
    expect(dialog.queryByText(/^This fee is for this batch only/)).not.toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '0');
    expect(dialog.getByText(/^This fee is for this batch only\. The course fee of .+ under Annexure 1 stays ₹10,000\.00 per student, GST 18% extra\.$/)).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'Amended rate');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    expect(await dialog.findByText('Per student course fee must be more than 0')).toBeInTheDocument();
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'Amended rate', fee: { fee_per_student: '0', pricing_method: 'PER_CANDIDATE', billing_units: null, tax_treatment: 'TAXABLE', gst_rate: '18.00', fee_includes_gst: false } });
  });

  it('takes another Annexure after an invoice for who may cancel it: says which one is cancelled, and names it', async () => {
    const may = { data: { ...invoicer, permissions: [...invoicer.permissions, 'invoices.cancel'] } };
    const s = set('GENERATED');
    const calls = serve({ ...routes(s), 'GET /auth/me': may, 'POST /batches/b1/revise-terms': { message: 'Configuration of the batch changed.' } });
    show(<LobbyPage />);
    const open = async (says = /^Another Annexure cancels INV\/1; new invoices/) => {
      await userEvent.click(await screen.findByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
      expect(await screen.findByText(says)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Change it anyway' }));
      return within(await screen.findByRole('dialog', { name: 'Change the configuration of IPP-B-0001 · IPP batch 1' }));
    };
    let dialog = await open();
    await waitFor(() => expect(dialog.getByRole('option', { name: 'Annexure 2' })).toBeInTheDocument());
    expect(dialog.queryByText(/This cannot be undone/)).not.toBeInTheDocument();
    await userEvent.selectOptions(dialog.getByLabelText(/^Annexure/), 'a2');
    expect(dialog.getByText(/^INV\/1 is cancelled with the reason below .+ This cannot be undone/)).toBeInTheDocument();
    expect(dialog.getByLabelText(/^Course fee per student/)).toHaveValue('11800.00');
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'Wrong Annexure');
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel invoice and change' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1));
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'Wrong Annexure', annexure_type_id: 'a2', cancel_invoices: ['i1'] });
    /* With a payment on it: not before that is reversed. */
    s.full.invoices[0]!.has_payment = true;
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    dialog = await open(/^A payment is recorded on INV\/1: the Annexure can change, and the invoice be corrected, only after/);
    expect(dialog.queryByLabelText(/^Also correct/)).not.toBeInTheDocument();
    expect(dialog.getByLabelText(/^Annexure/)).toBeDisabled();
    expect(dialog.getByText(/^A payment is recorded on INV\/1: reverse it first/)).toBeInTheDocument();
  });

  it('issues the invoices again on the new fee when that is ticked', async () => {
    const may = { data: { ...invoicer, permissions: [...invoicer.permissions, 'invoices.cancel', 'invoices.generate'] } };
    const calls = serve({ ...routes(set('GENERATED')), 'GET /auth/me': may, 'POST /batches/b1/revise-terms': { message: 'Configuration of the batch changed. Issued again: INV/2.' } });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Change it anyway' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Change the configuration of IPP-B-0001 · IPP batch 1' }));
    const tick = dialog.getByLabelText('Also correct the issued invoice: INV/1');
    expect(tick).not.toBeChecked();
    expect(dialog.getByText(/^Not ticked: INV\/1 keeps its amount/)).toBeInTheDocument();
    await userEvent.click(tick);
    expect(dialog.getByText(/^INV\/1 is cancelled with the reason below and issued again at once/)).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'Fee was wrong');
    await userEvent.click(dialog.getByRole('button', { name: 'Change and issue again' }));
    expect(await screen.findByText(/Issued again: INV\/2/)).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'Fee was wrong', reissue_invoices: ['i1'] });
  });

  it('fills in the engagement order of a configured batch that has none', async () => {
    const none = set();
    Object.assign(none.row, { engagement_order: null });
    Object.assign(none.full, { engagement_order: null });
    const calls = serve({ ...routes(none), 'GET /batches/engagement-order': { data: { order: 'TEST/WO/03 dated 10/12/2026', from: 'CLIENT' } }, 'POST /batches/b1/revise-terms': { message: 'Configuration of the batch changed.' } });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Change it anyway' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Change the configuration of IPP-B-0001 · IPP batch 1' }));
    await waitFor(() => expect(dialog.getByLabelText(/^Engagement Order/)).toHaveValue('TEST/WO/03 dated 10/12/2026'));
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'Order entered');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1));
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'Order entered', engagement_order: 'TEST/WO/03 dated 10/12/2026' });
  });

  it('takes another pricing and engagement order in the same form', async () => {
    const calls = serve({ ...routes(set()), 'POST /batches/b1/revise-terms': { message: 'Configuration of the batch changed.' } });
    show(<LobbyPage />);
    const open = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Change it anyway' }));
      return within(await screen.findByRole('dialog', { name: 'Change the configuration of IPP-B-0001 · IPP batch 1' }));
    };
    let dialog = await open();
    expect(dialog.getByRole('link', { name: 'Edit the batch' })).toHaveAttribute('href', '/batches/b1/edit');
    const order = dialog.getByLabelText(/^Engagement Order/);
    expect(order).toHaveValue('TEST/WO/01 dated 01/12/2026');
    await userEvent.clear(order);
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'Order replaced');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    expect(await dialog.findByText(/^Enter the engagement order/)).toBeInTheDocument();
    expect(sent(calls, 'POST')).toHaveLength(0);
    await userEvent.type(order, 'TEST/WO/02');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1));
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'Order replaced', engagement_order: 'TEST/WO/02' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    dialog = await open();
    await userEvent.selectOptions(dialog.getByLabelText(/^Pricing/), 'PER_MONTH');
    await userEvent.type(dialog.getByLabelText(/^Months billed per student/), '3');
    await userEvent.clear(dialog.getByLabelText(/^Course fee per student per month/));
    await userEvent.type(dialog.getByLabelText(/^Course fee per student per month/), '4000');
    expect(dialog.getByText(/^This fee is for this batch only/)).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'Paid monthly');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(2));
    expect(sent(calls, 'POST')[1]!.body).toEqual({ reason: 'Paid monthly', fee: { fee_per_student: '4000', pricing_method: 'PER_MONTH', billing_units: '3', tax_treatment: 'TAXABLE', gst_rate: '18.00', fee_includes_gst: false } });
  });

  it('keeps the fee of its own, says so, and can go back to the fee of the course', async () => {
    const s = set();
    const own = { fee_per_student: '12000.00', own_fee: true };
    Object.assign(s.row.configured!, own);
    Object.assign(s.full.snapshot.terms.financial, own, { version: null });
    const calls = serve({ ...routes(s), 'POST /batches/b1/revise-terms': { message: 'Configuration of the batch changed.' } });
    show(<LobbyPage />);
    expect(await screen.findByText('Annexure 1, ₹12,000.00 per student, GST 18% extra, for this batch only')).toBeInTheDocument();
    const open = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Change: IPP-B-0001 · IPP batch 1' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Change it anyway' }));
      return within(await screen.findByRole('dialog', { name: 'Change the configuration of IPP-B-0001 · IPP batch 1' }));
    };
    let dialog = await open();
    expect(dialog.getByLabelText(/^Course fee per student/)).toHaveValue('12000.00');
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'New payment terms');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1));
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'New payment terms' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    dialog = await open();
    await userEvent.click(dialog.getByRole('button', { name: /^Use the course fee: ₹10,000\.00/ }));
    expect(dialog.getByLabelText(/^Course fee per student/)).toHaveValue('10000.00');
    expect(dialog.getByText(/^The batch goes back to the fee of/)).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText(/^Reason for the change/), 'No special rate');
    await userEvent.click(dialog.getByRole('button', { name: 'Change configuration' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(2));
    expect(sent(calls, 'POST')[1]!.body).toEqual({ reason: 'No special rate', course_fee: true });
  });

  it('is only shown to someone who may not change it', async () => {
    serve({ ...routes(set()), 'GET /auth/me': { data: person('Ravi', 'batches.view') } });
    show(<LobbyPage />);
    expect(await screen.findByText('Read only.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Change/ })).not.toBeInTheDocument();
  });

  it('asks before it is edited, also by its address', async () => {
    serve(routes(set()));
    show(<Routes><Route path="/batches/:id/edit" element={<BatchEdit />} /></Routes>, '/batches/b1/edit');
    expect(await screen.findByText('The invoice for this batch is already configured, so the batch is read only.')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Batch name/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit it anyway' }));
    expect(screen.getByLabelText(/^Batch name/)).toHaveValue('IPP batch 1');
    expect(screen.getByLabelText(/^Reason for the change/)).toBeInTheDocument();
  });

  it('takes another Annexure on the form of the batch, but not once there is an invoice', async () => {
    const calls = serve({ ...routes(set()), 'PATCH /batches/b1': { data: { id: 'b1' }, message: 'Batch updated' } });
    const page = <Routes><Route path="/batches/:id/edit" element={<BatchEdit />} /><Route path="*" element={<p>Saved</p>} /></Routes>;
    const { unmount } = show(page, '/batches/b1/edit');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit it anyway' }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Annexure 2' })).toBeInTheDocument());
    await userEvent.selectOptions(screen.getByLabelText(/^Annexure/), 'a2');
    await userEvent.type(screen.getByLabelText(/^Reason for the change/), 'Moved');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ annexure_type_id: 'a2', reason: 'Moved' });
    unmount();
    serve(routes(set('GENERATED')));
    show(page, '/batches/b1/edit');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit it anyway' }));
    expect(screen.getByLabelText(/^Annexure/)).toBeDisabled();
    expect(screen.getByText(/^An invoice of the batch is issued: change it with Change configuration/)).toBeInTheDocument();
  });
});

describe('notifications', () => {
  it('are counted in the frame and marked as read', async () => {
    let unread = 1;
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'batches.view', 'invoices.view') },
      'GET /notifications/unread': () => ({ data: { unread } }),
      'GET /lobby/count': { data: { waiting: 3 } },
      'GET /notifications': () => ({ data: [{ id: 'n1', kind: 'BATCH_STARTED', title: 'Batch 1 has started', body: 'Pune', batch_id: 'b1', created_at: '2027-01-10T04:00:00.000Z', is_read: unread === 0 }], meta: { page: 1, limit: 25, total: 1, totalPages: 1, unread } }),
      'POST /notifications/read': () => {
        unread = 0;
        return { data: { marked: 1, unread: 0 } };
      },
    });
    token.set('t');
    render(<MemoryRouter initialEntries={['/notifications']}><App /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Notifications, 1 not read' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /^Started Courses ?: ?3 waiting$/ })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open the batch: Batch 1 has started' })).toHaveAttribute('href', '/batches/b1');
    await userEvent.click(screen.getByRole('button', { name: /^Mark as read/ }));
    expect(await screen.findByRole('link', { name: 'Notifications' })).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ ids: ['n1'] });
  });

  it('say so when there are none', async () => {
    serve({ 'GET /auth/me': { data: person('Asha') } });
    show(<NotificationsPage />);
    expect(await screen.findByText('There are no notifications yet.')).toBeInTheDocument();
  });
});

const content: InvoiceContent = {
  title: 'TAX INVOICE', invoice_number: 'INV/26-27/0001', invoice_date: '2027-01-10', sac_code: '999293',
  seller: { name: 'Test Vendor Pvt Ltd', address: '1 Test Road, Pune, Maharashtra', state: 'Maharashtra', gstin: '27AAAAA0000A1Z5', pan: 'AAAAA0000A', bank_name: 'Test Bank', bank_account_name: 'Test Vendor Pvt Ltd', bank_account_number: '000000000000', bank_ifsc: 'TEST0000001', bank_branch: 'Test Branch', signatory_name: null, signatory_designation: null },
  buyer: { name: 'Test Client', billing_address: '2 Test Street, Mumbai', state: 'Maharashtra', state_code: '27', country: 'India', gstin: '27BBBBB1111B1Z5', buyer_name: 'A. Buyer', vendor_code: 'V-1' },
  po: { number: 'PO-77', line_item: '10' }, financial: { tax_treatment: 'TAXABLE' },
  line: { description: 'Web Development, first day', quantity: 28, unit_price: '10000.00', pricing_method: 'PER_CANDIDATE', billing_units: null, percentage: '50.00' },
  tax: { supply_type: 'INTRA_STATE', cgst_rate: '9.00', sgst_rate: '9.00', igst_rate: '0.00', taxable: '140000.00', cgst: '12600.00', sgst: '12600.00', igst: '0.00', gst: '25200.00', total: '165200.00' },
  amount_in_words: 'One lakh sixty five thousand two hundred rupees only', rate_note: null, terms_and_conditions: null, footer_text: null, replaces: null,
};

describe('the invoice on its page', () => {
  it('is laid out as the PDF, with what was stored when it was issued', () => {
    render(<InvoiceSheet id="i1" c={content} />);
    const sheet = within(screen.getByRole('region', { name: 'The tax invoice' }));
    for (const text of ['TAX INVOICE', 'DATE: 10/01/27', 'INVOICE No. – INV/26-27/0001', 'P.O. No.- PO-77', 'BILL TO:', 'GSTIN No. : 27AAAAA0000A1Z5', 'Gst No.- 27BBBBB1111B1Z5', 'Buyer Name :- A. Buyer', 'CGST (9%)', 'SGST (9%)', '(Per Candidate)', '50% of the fee', 'SAC: 999293', '10,000.00', 'TOTAL', '25,200.00', 'In Word- One lakh sixty five thousand two hundred rupees only.', 'IFSC Code: TEST0000001', 'TEST VENDOR PVT LTD', 'Authorised Signatory'])
      expect(sheet.getByText(text), text).toBeInTheDocument();
    expect(sheet.getByText('Vendor Code:-').parentElement).toHaveTextContent('Vendor Code:- V-1');
    /* This company has no logo. */
    expect(sheet.queryByRole('img')).not.toBeInTheDocument();
    expect(sheet.getAllByText('1,40,000.00')).toHaveLength(2);
    expect(sheet.getAllByText('1,65,200.00')).toHaveLength(2);
    /* The address already names the state. */
    expect(sheet.queryByText('Maharashtra', { exact: true })).toBeInTheDocument();
  });

  it('is laid out as the client\'s sample when it was issued in that format, in ruled tables', () => {
    const c: InvoiceContent = {
      ...content,
      format: 2,
      buyer: { ...content.buyer, buyer_name: 'The Registrar', engagement_order: 'TEST/WO/01 dated 01/12/2026' },
      po: { number: 'PO-77', line_item: '10', date: '2026-12-02' },
      line: { ...content.line, unit_price_excl: '10000.00', unit_price_incl: '11800.00', batch_value: '280000.00' },
      amount_in_words: 'Rupees One Lakh Sixty Five Thousand Two Hundred Only',
      programme: 'Web Development (Annexure 1) – 3 months',
      basis: 'Basis: 50% of the total programme value of Batch B-1.',
      documents: ['Attendance sheet', 'List of candidates'],
      declaration: 'Test declaration.',
    };
    render(<InvoiceSheet id="i1" c={c} />);
    const sheet = within(screen.getByRole('region', { name: 'The tax invoice' }));
    const refs = within(sheet.getByRole('table', { name: 'The invoice and its orders' }));
    for (const [k, v] of [['Invoice No.', 'INV/26-27/0001'], ['Invoice Date', '10/01/2027'], ['Engagement Order', 'TEST/WO/01 dated 01/12/2026'], ['Batch-wise Order', 'PO-77 dated 02/12/2026'], ['Programme', 'Web Development (Annexure 1) – 3 months'], ['Place of Supply', 'Maharashtra']])
      expect(refs.getByRole('rowheader', { name: k }).nextElementSibling, k).toHaveTextContent(v!);
    const parties = within(sheet.getByRole('table', { name: 'Supplier and recipient' }));
    for (const text of ['Test Vendor Pvt Ltd', 'GSTIN: 27AAAAA0000A1Z5', 'PAN: AAAAA0000A', 'The Registrar', 'Test Client', 'GSTIN: 27BBBBB1111B1Z5', 'Vendor Code: V-1']) expect(parties.getByText(text), text).toBeInTheDocument();
    const amounts = within(sheet.getByRole('table', { name: 'What is invoiced' }));
    for (const text of ['Candidates', 'Rate per Candidate (excl. GST)', 'Amount Claimed – 50% (excl. GST)', '2,80,000.00', 'CGST @ 9%', 'SGST @ 9%', 'Total Invoice Value (incl. GST)', '1,65,200.00']) expect(amounts.getByText(text), text).toBeInTheDocument();
    expect(amounts.getByRole('rowheader', { name: 'Total Taxable Value' }).nextElementSibling).toHaveTextContent('1,40,000.00');
    for (const text of ['Rupees One Lakh Sixty Five Thousand Two Hundred Only', 'Basis: 50% of the total programme value of Batch B-1.', 'Attendance sheet, List of candidates.', 'Test declaration.', 'Authorised Signatory (Signature & Seal)']) expect(sheet.getByText(text), text).toBeInTheDocument();
    expect(within(sheet.getByRole('table', { name: 'Bank details for payment' })).getByRole('rowheader', { name: 'IFSC' }).nextElementSibling).toHaveTextContent('TEST0000001');
    /* No logo: the name of the company across the top, and its address at the foot. */
    expect(sheet.getAllByText('Test Vendor Pvt Ltd')[0]).toHaveClass('banner-name');
    expect(sheet.getAllByText('1 Test Road, Pune, Maharashtra').map((e) => e.className)).toEqual(['line', 'page-foot']);
    expect(sheet.queryByText('BILL TO:')).not.toBeInTheDocument();
  });

  it('since the sample of 2027-01-01 ends with Authorised Signatory alone', () => {
    render(<InvoiceSheet id="i1" c={{ ...content, format: 3, basis: null, documents: [], declaration: null }} />);
    expect(screen.getByText('Authorised Signatory')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Supplier and recipient' })).toBeInTheDocument();
    for (const gone of [/Signature & Seal/, /^Basis/, /Declaration/, /Supporting documents/]) expect(screen.queryByText(gone)).not.toBeInTheDocument();
  });

  it('has the logo it was issued with, and addresses broken as the PDF breaks them', async () => {
    const calls = serve({ 'GET /auth/me': { data: person('Asha') } });
    show(<InvoiceSheet id="i1" c={{ ...content, seller: { ...content.seller, logo_document_id: 'd1', address: 'The Example, Fourth Floor, Behind Sample Petrol Pump, Sample Nagar, Nashik, Maharashtra 422000' }, buyer: { ...content.buyer, billing_address: '2 Test Street,\nMumbai 400001' } }} />);
    expect(await screen.findByRole('img', { name: 'Logo of Test Vendor Pvt Ltd' })).toBeInTheDocument();
    expect(sent(calls, 'GET', '/invoices/i1/logo')).toHaveLength(1);
    for (const line of ['The Example, Fourth Floor,', 'Behind Sample Petrol Pump, Sample Nagar,', 'Nashik, Maharashtra 422000', '2 Test Street,', 'Mumbai 400001', 'India']) expect(screen.getByText(line), line).toBeInTheDocument();
  });

  it('says who issued it; one issued by the system before keeps saying so', async () => {
    const invoice = {
      id: 'i1', invoice_number: content.invoice_number, invoice_date: content.invoice_date, due_date: '2027-02-09', status: 'ISSUED', payment_status: 'PAYMENT_PENDING', batch_id: 'b1', batch_name: 'IPP-B-0001 · IPP batch 1', program_name: 'Internship Program',
      course_name: 'Web Development', annexure_name: 'Annexure 3', milestone_id: 'm1', milestone_code: 'M1', milestone_name: 'First day', percentage: '50.00', total_amount: '165200.00', received: '0.00', outstanding: '165200.00', replaces_invoice_id: null,
      created_at: '2027-01-10T04:00:00.000Z', created_by_name: null, auto_issued: true, content,
    };
    serve({ 'GET /auth/me': { data: person('Asha', 'invoices.view', 'invoices.generate') }, 'GET /invoices/i1': { data: invoice } });
    show(<Routes><Route path="/invoices/:id" element={<InvoicePage />} /></Routes>, '/invoices/i1');
    expect(await screen.findByText(/10\/01\/2027, 09:30 automatically/)).toBeInTheDocument();
    expect(screen.queryByText(/mail/i)).not.toBeInTheDocument();
  });
});
