import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AnnexurePage } from '../src/pages/annexures';
import { LobbyPage } from '../src/pages/lobby';
import { person, sent, serve, show } from './server';

/* The table of an Annexure with payment terms for each row, and the row a batch follows (docs/OPEN_QUESTIONS.md, Q-80). Made-up courses. */
const item = (sequence: number, name: string, percentage: string, eligibility_type: string, date_method: string, date_value: string | null = null) => ({ sequence, code: `M${sequence}`, name, percentage, eligibility_type, date_method, date_value, fixed_date: null, placement_threshold: null });
const terms = { set_id: 's7', version: 1, activated_at: '2027-01-01T05:00:00.000Z', activated_by: 'Asha', items: [item(1, 'Commencement of the course', '60.00', 'COMMENCEMENT', 'START_DATE'), item(2, 'Completion of 15 training days', '40.00', 'CUSTOM', 'DAYS_FROM_START', '15.00')] };
const rows = {
  table: { file_name: 'Annexure.docx', uploaded_at: '2027-01-01T05:00:00.000Z', columns: [{ label: 'Sr.', width: 550 }, { label: 'Training Programme', width: 4300 }, { label: 'Eligibility', width: 6200 }, { label: 'Duration', width: 1150 }, { label: 'Rate quoted', width: 2300 }] },
  rows: [
    { id: 'h1', kind: 'HEADING', sr_no: null, programme: null, duration: null, cells: ['Group A – Test courses', '', '', '', ''], terms: null },
    { id: 'r1', kind: 'COURSE', sr_no: '1', programme: 'First Course', duration: 'One Month', cells: ['1', 'First Course', 'Anyone', 'One Month', '11'], terms: null },
    { id: 'r2', kind: 'COURSE', sr_no: '2', programme: 'Second Course', duration: '3 Months', cells: ['2', 'Second Course', 'Diploma holders', '3 Months', '22'], terms },
  ],
};
const annexure = { id: 'a1', code: 'ANNEXURE_1', name: 'Annexure 1', description: null, workflow: 'ANNEXURE_1', is_active: true, rules: { milestone_types: {}, first_milestone: null, placement_last: true }, invoice_description: 'Batch {BATCH}', active_milestone_sets: 1, batches: 0, delete_problem: null };
const all = ['annexure_config.view', 'annexure_config.configure', 'milestone_config.view', 'milestone_config.configure', 'milestone_config.activate'];
const open = (more: Parameters<typeof serve>[0] = {}, may = all) => {
  const calls = serve({ 'GET /auth/me': { data: person('Asha', ...may) }, 'GET /annexure-types': { data: [annexure] }, 'GET /annexure-types/a1/rows': { data: rows }, 'GET /milestone-configs': { data: [] }, ...more });
  show(<Routes><Route path="/config/annexures/:id" element={<AnnexurePage />} /></Routes>, '/config/annexures/a1');
  return calls;
};

describe('the table of an Annexure', () => {
  it('is shown as in its file, with the payment terms of each row', async () => {
    open();
    const table = within(await screen.findByRole('table', { name: 'Table of Annexure 1' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent).slice(0, 6)).toEqual(['Sr.', 'Training Programme', 'Eligibility', 'Duration', 'Rate quoted', 'Payment terms']);
    expect(table.getByText('Group A – Test courses')).toBeInTheDocument();
    expect(table.getByText('Diploma holders').closest('tr')).toHaveTextContent('2Second CourseDiploma holders3 Months2260% Commencement of the course40% Completion of 15 training days');
    expect(table.getByRole('row', { name: /First Course.*General payment terms/ })).toBeInTheDocument();
  });

  it('has no buttons for who may only look', async () => {
    open({}, ['annexure_config.view']);
    await screen.findByRole('table', { name: 'Table of Annexure 1' });
    expect(screen.queryByRole('button', { name: /(payment terms|rate) of/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload a new file' })).not.toBeInTheDocument();
  });

  it('a rate is corrected on its row, for who may configure the Annexure', async () => {
    const t = { ...rows, table: { ...rows.table, columns: rows.table.columns.map((c) => ({ ...c, rate: c.label === 'Rate quoted' })) } };
    const calls = open({ 'GET /annexure-types/a1/rows': { data: t }, 'PUT /annexure-rows/r1/rates': { message: 'Rate of Sr. No. 1 saved.', data: {} } });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit the rate of Sr. No. 1, First Course' }));
    const d = within(screen.getByRole('dialog'));
    const field = d.getByLabelText(/^Rate quoted/);
    expect(field).toHaveValue('11');
    await userEvent.click(d.getByRole('button', { name: 'Save rate' }));
    expect(d.getByText('The rate is the same as before')).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, '12x');
    await userEvent.click(d.getByRole('button', { name: 'Save rate' }));
    expect(d.getByText(/^Enter an amount such as/)).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, '1,40,000');
    await userEvent.click(d.getByRole('button', { name: 'Save rate' }));
    expect(await screen.findByText('Rate of Sr. No. 1 saved.')).toBeInTheDocument();
    expect(sent(calls, 'PUT')[0]!.body).toEqual({ rates: [{ column: 4, value: '1,40,000' }] });
  });

  it('a row gets any payments and conditions, saved only at 100%', async () => {
    const calls = open({ 'PUT /annexure-rows/r1/payment-terms': { message: 'Payment terms of Sr. No. 1 saved.', data: {} } });
    await userEvent.click(await screen.findByRole('button', { name: 'Set the payment terms of Sr. No. 1, First Course' }));
    const d = within(screen.getByRole('dialog'));
    const pay = (n: number) => within(d.getByRole('region', { name: `Payment ${n}` }));
    const fill = async (n: number, share: string, condition: string) => {
      if (n > 1) await userEvent.click(d.getByRole('button', { name: 'Add payment' }));
      await userEvent.type(pay(n).getByLabelText(/^Share of the fee/), share);
      await userEvent.selectOptions(pay(n).getByLabelText(/^Payable/), condition);
    };
    await fill(1, '30', 'At the commencement of the course');
    expect(d.getByText('Total: 30% (must be 100%)')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Save payment terms' }));
    expect(d.getByText(/They must be 100% together/)).toBeInTheDocument();
    await fill(2, '20', 'At the middle of the course (50% of the duration)');
    await fill(3, '20', 'After a number of training days');
    await userEvent.click(d.getByRole('button', { name: 'Save payment terms' }));
    expect(pay(3).getByText('Enter a whole number of days')).toBeInTheDocument();
    await userEvent.type(pay(3).getByLabelText(/^Training days completed/), '20');
    await fill(4, '30', 'On another milestone or condition');
    await userEvent.type(pay(4).getByLabelText(/^Milestone or condition/), 'Submission of the report');
    await userEvent.selectOptions(pay(4).getByLabelText(/^Due/), 'DAYS_AFTER_PREVIOUS');
    await userEvent.type(pay(4).getByLabelText(/^Days after/), '10');
    expect(d.getByText('Total: 100%')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Save payment terms' }));
    expect(await screen.findByText('Payment terms of Sr. No. 1 saved.')).toBeInTheDocument();
    const items = (sent(calls, 'PUT')[0]!.body as { items: Record<string, unknown>[] }).items;
    expect(items.map((i) => [i.code, i.percentage, i.eligibility_type, i.date_method, i.date_value, i.name])).toEqual([
      ['M1', '30', 'COMMENCEMENT', 'START_DATE', null, 'Commencement of the course'],
      ['M2', '20', 'MID_COURSE', 'PERCENT_OF_DURATION', '50', 'Middle of the course'],
      ['M3', '20', 'CUSTOM', 'DAYS_FROM_START', '20', 'Completion of 20 training days'],
      ['M4', '30', 'CUSTOM', 'DAYS_AFTER_PREVIOUS', '10', 'Submission of the report'],
    ]);
  }, 20000);

  it('opens the terms of a row as they were entered', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Change the payment terms of Sr. No. 2, Second Course' }));
    const d = within(screen.getByRole('dialog'));
    expect(d.getAllByLabelText(/^Payable/).map((s) => (s as HTMLSelectElement).value)).toEqual(['START', 'DAYS']);
    expect(d.getByLabelText(/^Training days completed/)).toHaveValue('15');
  });
});

describe('a batch being configured', () => {
  it('asks for the Annexure, then its Sr. No., shows all of that row, and then goes on to the fee', async () => {
    const batch = {
      id: 'b1', status: 'DRAFT', name: 'Test batch', program_id: 'p1', program_name: 'Program', course_id: 'c1', course_name: 'Course', annexure_type_id: null, annexure_name: null, batch_quantity: 30, approved_quantity: 28, start_date: '2027-01-01', end_date: '2027-03-31',
      external_code: 'IPP-B-0043', external_course: null, centre_name: null, district_name: null, external_started_at: '2026-12-30T05:40:12.000Z', external_ended_at: null, state: 'WAITING', waiting_from: '2027-01-01', configured: null,
      needs: [{ code: 'CONFIGURE', text: 'Configure this batch' }], engagement_order: 'TEST/WO/01', client_engagement_order: null, suggested_engagement_order: null, suggested_from: null,
    };
    const fee = { id: 'f1', course_id: 'c1', annexure_type_id: 'a1', annexure_name: 'Annexure 1', fee_per_student: '9000.00', fee_includes_gst: false, tax_treatment: 'TAXABLE', gst_rate: '18.00', pricing_method: 'PER_CANDIDATE', billing_units: null, effective_from: '2026-11-13', effective_to: null, status: 'ACTIVE' };
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'batches.view', 'batches.edit', 'financial_config.view', 'financial_config.configure', 'financial_config.activate') },
      'GET /lobby': { data: [batch] }, 'GET /lobby/count': { data: { waiting: 1, configured: 0 } }, 'GET /annexure-types': { data: [annexure] }, 'GET /annexure-types/a1/rows': { data: rows },
      'GET /milestone-configs': { data: [] }, 'GET /financial-configs': { data: [fee] }, 'GET /courses/c1': { data: { id: 'c1', program_id: 'p1' } }, 'POST /lobby/b1/configure': { message: 'Configured.' },
    });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: /^Configure: IPP-B-0043/ }));
    const d = within(screen.getByRole('dialog'));
    await waitFor(() => expect(d.getByRole('option', { name: 'Annexure 1' })).toBeInTheDocument());
    await userEvent.selectOptions(d.getByLabelText(/^Annexure/), 'Annexure 1');
    const serial = await d.findByLabelText(/^Sr\. No\. in the Annexure/);
    expect(d.queryByLabelText(/^Course fee/)).not.toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Save and start' }));
    expect(d.getByText('Choose the Sr. No. of the Annexure')).toBeInTheDocument();
    await userEvent.selectOptions(serial, '2. Second Course (3 Months)');
    const details = within(d.getByRole('region', { name: 'Details of Sr. No. 2' }));
    for (const text of ['Training Programme', 'Second Course', 'Diploma holders', '3 Months', 'Rate quoted', '22']) expect(details.getByText(text)).toBeInTheDocument();
    expect(within(d.getByRole('table', { name: 'Payment terms of Sr. No. 2' })).getByText('40%')).toBeInTheDocument();
    /* The row has its own terms, so no others are offered. */
    expect(d.queryByLabelText(/^Milestone configuration/)).not.toBeInTheDocument();
    await userEvent.type(d.getByLabelText(/^Course fee/), '12000');
    await userEvent.click(d.getByRole('button', { name: 'Save and start' }));
    await waitFor(() => expect(sent(calls, 'POST', '/lobby/b1/configure')).toHaveLength(1));
    expect(sent(calls, 'POST', '/lobby/b1/configure')[0]!.body).toMatchObject({ annexure_type_id: 'a1', annexure_row_id: 'r2', fee: { fee_per_student: '12000', milestone_config_set_id: null } });
  }, 20000);

  it('an approved batch is asked for its Sr. No. too, saved before the fee', async () => {
    const batch = {
      id: 'b1', status: 'APPROVED', name: 'By hand', program_id: 'p1', program_name: 'Program', course_id: 'c1', course_name: 'Course', annexure_type_id: 'a1', annexure_name: 'Annexure 1', batch_quantity: 30, approved_quantity: 28, start_date: '2027-01-01', end_date: '2027-03-31',
      external_code: null, external_course: null, centre_name: null, district_name: null, external_started_at: null, external_ended_at: null, state: 'WAITING', waiting_from: '2027-01-01', configured: null,
      needs: [{ code: 'FEE', text: 'The course has no fee' }], engagement_order: 'TEST/WO/01', client_engagement_order: null, suggested_engagement_order: null, suggested_from: null,
    };
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'batches.view', 'batches.edit', 'financial_config.view', 'financial_config.configure', 'financial_config.activate') },
      'GET /lobby': { data: [batch] }, 'GET /lobby/count': { data: { waiting: 1, configured: 0 } }, 'GET /annexure-types': { data: [annexure] }, 'GET /annexure-types/a1/rows': { data: rows },
      'GET /milestone-configs': { data: [] }, 'GET /financial-configs': { data: [] }, 'GET /courses/c1': { data: { id: 'c1', program_id: 'p1' } },
      'POST /lobby/b1/configure': { message: 'Row.' }, 'POST /financial-configs': { data: { id: 'f9' } }, 'POST /financial-configs/f9/activate': { message: 'Fee in use.' },
    });
    show(<LobbyPage />);
    await userEvent.click(await screen.findByRole('button', { name: /^Configure: / }));
    const d = within(screen.getByRole('dialog'));
    await userEvent.selectOptions(await d.findByLabelText(/^Sr\. No\. in the Annexure/), '2. Second Course (3 Months)');
    await userEvent.type(d.getByLabelText(/^Course fee/), '12000');
    await userEvent.click(d.getByRole('button', { name: 'Save and start' }));
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(3));
    expect(sent(calls, 'POST').map((c) => c.path)).toEqual(['/lobby/b1/configure', '/financial-configs', '/financial-configs/f9/activate']);
    expect(sent(calls, 'POST')[0]!.body).toEqual({ annexure_type_id: 'a1', annexure_row_id: 'r2' });
  }, 20000);
});
