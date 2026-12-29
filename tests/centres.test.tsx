import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BatchEdit, BatchList, BatchPage } from '../src/pages/batches';
import { ManagementDashboard } from '../src/pages/dashboard';
import { CentresPage } from '../src/pages/masters';
import type { Permission } from '../src/types';
import { person, sent, serve, show } from './server';

const there = { id: 'n1', name: 'Pune East', code: 'PE', district_name: 'Pune', source: 'API', is_active: true, batches: 3 };
const here = { id: 'n2', name: 'Nagpur', code: null, district_name: null, source: 'MANUAL', is_active: true, batches: 0 };
const keeper = person('Asha', 'masters.view', 'masters.create', 'masters.edit', 'masters.delete', 'batches.view', 'batches.edit');

describe('the centres', () => {
  it('of the other system are only switched on and off here; others are added and changed', async () => {
    const calls = serve({ 'GET /auth/me': { data: keeper }, 'GET /centres': { data: [there, here] }, 'PATCH /centres/n1': { message: 'Centre updated' }, 'POST /centres': { status: 201, message: 'Centre added' } });
    show(<CentresPage />);
    const row = within((await screen.findByText('Pune East')).closest('tr')!);
    expect(row.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await userEvent.click(row.getByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText(/^Centre name/)).toBeDisabled();
    expect(dialog.getByText(/comes from the other system/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('checkbox', { name: /Active/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent(calls, 'PATCH')[0]?.body).toEqual({ is_active: false }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add centre' }));
    await userEvent.type(screen.getByLabelText(/^Centre name/), 'Satara');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent(calls, 'POST')[0]?.body).toEqual({ name: 'Satara', code: null, is_active: true }));
  });

  it('is not offered as a filter while there is none', async () => {
    serve({ 'GET /auth/me': { data: keeper } });
    show(<BatchList />);
    expect(await screen.findByLabelText('Program')).toBeInTheDocument();
    expect(screen.queryByLabelText('Centre')).not.toBeInTheDocument();
  });
});

describe('the centre and the end of a batch', () => {
  const batch = (over: object) => ({
    id: 'b1', status: 'DRAFT', name: 'Batch 1', program_id: 'p1', program_name: 'Program', course_id: 'c1', course_name: 'Course', annexure_type_id: 'a1', batch_quantity: 30, approved_quantity: 28, start_date: '2027-01-01',
    end_date: '2027-03-31', centre_id: 'n1', centre_name: 'Pune East', source: 'API', field_sources: {}, milestones: [], ...over,
  });
  const edit = (b: object, routes = {}) => {
    const calls = serve({ 'GET /auth/me': { data: keeper }, 'GET /centres': { data: [there, here] }, 'GET /batches/b1': { data: b }, ...routes });
    show(<Routes><Route path="/batches/:id/edit" element={<BatchEdit />} /><Route path="*" element={<p>Saved</p>} /></Routes>, '/batches/b1/edit');
    return calls;
  };
  it('are kept in the other system when it gives them', async () => {
    edit(batch({ centre_from: 'IPP', end_from: 'IPP', external_ended_at: null }));
    const field = await screen.findByLabelText(/^Centre/);
    expect(field).toBeDisabled();
    await waitFor(() => expect(field).toHaveDisplayValue('Pune East, Pune'));
    expect(screen.getByText(/^The planned day\. When the batch ends in IPP, the real one comes here/)).toBeInTheDocument();
  });

  it('the centre is chosen here otherwise', async () => {
    const calls = edit(batch({ centre_from: null, end_from: null, centre_id: null, centre_name: null, engagement_order: 'TEST/WO/01 dated 01/12/2026' }), { 'PATCH /batches/b1': { message: 'Saved', data: { id: 'b1' } } });
    const field = await screen.findByLabelText(/^Centre/);
    await waitFor(() => expect(within(field).getByRole('option', { name: 'Nagpur' })).toBeInTheDocument());
    await userEvent.selectOptions(field, 'Nagpur');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved', { selector: 'p' })).toBeInTheDocument();
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ centre_id: 'n2' });
  });

  it('needs an engagement order: filled in from the last batch when the client has none, and never left empty', async () => {
    const calls = edit(batch({ centre_from: null, end_from: null, engagement_order: null }), {
      'GET /batches/engagement-order': { data: { order: 'TEST/WO/03 dated 10/12/2026', from: 'LAST_BATCH', batch_order: { number: 'TEST/BO/1', date: '2026-12-16' } } },
      'PATCH /batches/b1': { message: 'Saved', data: { id: 'b1' } },
    });
    const order = await screen.findByLabelText(/^Engagement Order/);
    await waitFor(() => expect(order).toHaveValue('TEST/WO/03 dated 10/12/2026'));
    expect(order).toHaveAttribute('aria-required', 'true');
    expect(screen.getAllByText(/Filled in from the last batch that has one/)).toHaveLength(2);
    await userEvent.clear(order);
    /* So is the Batch-wise Order with its date; it can be typed over. */
    const number = screen.getByLabelText(/^Client PO number/);
    expect(number).toHaveValue('TEST/BO/1');
    expect(screen.getByLabelText(/^Client PO date/)).toHaveValue('2026-12-16');
    await userEvent.clear(number);
    await userEvent.type(number, 'TEST/PO/9');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Enter the engagement order: it is printed on the invoices of this batch')).toBeInTheDocument();
    expect(sent(calls, 'PATCH')).toHaveLength(0);
    await userEvent.type(order, 'TEST/WO/04 dated 11/12/2026');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved', { selector: 'p' })).toBeInTheDocument();
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ engagement_order: 'TEST/WO/04 dated 11/12/2026', client_po_number: 'TEST/PO/9', client_po_date: '2026-12-16' });
  });
});

describe('the management dashboard', () => {
  const sums = { invoices: 1, invoice_amount: '177000.00', received: '7000.00', outstanding: '170000.00', total_courses: 1, total_batches: 1, total_student_quantity: 30, upcoming_receivables: '0.00' };
  const who = person('Head', 'management_dashboard.view', 'management_dashboard.view_programs');
  const centres = (known: boolean) => [...(known ? [{ centre_id: 'n1', centre_name: 'Pune East', district_name: 'Pune', ...sums }] : []), { centre_id: null, centre_name: null, district_name: null, ...sums }];
  it('has the totals by centre, with what has none in its own row', async () => {
    const calls = serve({ 'GET /auth/me': { data: who }, 'GET /centres': { data: [there] }, 'GET /dashboard/centres': { data: centres(true) } });
    show(<ManagementDashboard />);
    const table = within(await screen.findByRole('table', { name: 'Centre-wise overview' }));
    expect(table.getByText('Pune East')).toBeInTheDocument();
    expect(table.getByText('Centre not known')).toBeInTheDocument();
    await userEvent.selectOptions(await screen.findByLabelText('Centre'), 'Pune East');
    await waitFor(() => expect(sent(calls, 'GET', '/dashboard/programs').at(-1)!.query).toMatchObject({ centre_id: 'n1' }));
  });
  it('has none of it while no batch has a centre', async () => {
    const calls = serve({ 'GET /auth/me': { data: who }, 'GET /dashboard/centres': { data: centres(false) } });
    show(<ManagementDashboard />);
    await waitFor(() => expect(sent(calls, 'GET', '/dashboard/centres')).not.toHaveLength(0));
    expect(await screen.findByRole('heading', { name: 'Courses' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Centres' })).not.toBeInTheDocument();
  });
});

describe('a batch that came from the other system', () => {
  const page = (over: object, ...can: Permission[]) => {
    serve({
      'GET /auth/me': { data: person('Asha', 'batches.view', ...can) },
      'GET /batches/b1': {
        data: {
          id: 'b1', external_code: 'TEST-B-0001', status: 'DRAFT', name: 'Batch 1', program_name: 'Program', course_name: 'Course', annexure_type_id: null, batch_quantity: 30, approved_quantity: 28,
          start_date: '2026-12-01', end_date: '2027-02-28', source: 'API', configured_at: null, field_sources: {}, milestones: [], conflicts: [], purchase_orders: [], invoices: [], snapshot: null, terms_problem: null, ...over,
        },
      },
    });
    show(<Routes><Route path="/batches/:id" element={<BatchPage />} /></Routes>, '/batches/b1');
  };
  it('is configured first: it offers Configure, not Approve', async () => {
    page({}, 'batches.approve', 'financial_config.configure', 'financial_config.activate');
    expect(await screen.findByRole('link', { name: 'Configure' })).toHaveAttribute('href', '/lobby?state=WAITING&search=TEST-B-0001');
    expect(screen.queryByRole('button', { name: 'Approve batch' })).not.toBeInTheDocument();
  });
  it('offers neither to someone who may not configure', async () => {
    page({}, 'batches.approve', 'financial_config.configure');
    expect(await screen.findByRole('link', { name: 'See what is missing' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Configure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve batch' })).not.toBeInTheDocument();
  });
  it.each([['configured', { configured_at: '2026-12-29T10:00:00Z' }], ['entered by hand', { source: 'MANUAL' }]])('is approved as before once %s', async (_, over) => {
    page(over, 'batches.approve', 'financial_config.configure', 'financial_config.activate');
    expect(await screen.findByRole('button', { name: 'Approve batch' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Configure' })).not.toBeInTheDocument();
  });
});
