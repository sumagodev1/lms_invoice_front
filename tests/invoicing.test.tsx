import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { today } from '../src/format';
import { GenerateDialog, InvoicingGrid } from '../src/pages/invoicing';
import { AddPayment } from '../src/pages/payments';
import { person, refused, sent, serve, show } from './server';

const me = { 'GET /auth/me': { data: person('Kiran', 'payments.add', 'invoices.generate') } };
/* The next number, by the financial year of the date. */
const next = { 'GET /batch-milestones/m1/next-invoice': (c: { query: Record<string, string> }) => ({ data: { invoice_number: c.query.date && c.query.date < '2026-04-01' ? 'INV/2025-26/0003' : 'INV/2026-27/0007', invoice_date: c.query.date ?? today(), earliest: '2026-03-01', latest: today() } }) };
const invoice = { id: 'i1', invoice_number: 'INV/2026-27/0004', total_amount: '259600.00', received: '50000.00', outstanding: '209600.00' };
const settings = { 'GET /settings': { data: { payment_modes: ['NEFT', 'CHEQUE'] } } };

describe('recording a payment', () => {
  const openForm = async (routes: Parameters<typeof serve>[0]) => {
    const calls = serve({ ...me, ...settings, ...routes });
    const onDone = vi.fn();
    const onClose = vi.fn();
    show(<AddPayment invoice={invoice} onClose={onClose} onDone={onDone} />);
    const amount = await screen.findByLabelText(/Amount received/);
    await screen.findByRole('option', { name: 'NEFT' });
    return { calls, onDone, onClose, amount, user: userEvent.setup(), save: () => screen.getByRole('button', { name: 'Save payment' }) };
  };

  it('says what stays outstanding while the amount is typed', async () => {
    const { amount, user } = await openForm({});
    await user.type(amount, '9600.50');
    expect(screen.getByText('Partial payment: ₹1,99,999.50 stays outstanding.')).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, '209600');
    expect(screen.getByText('Full payment: nothing stays outstanding.')).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, '209600.01');
    expect(screen.getByText(/₹0\.01 more than what is outstanding: this cannot be saved\./)).toBeInTheDocument();
  });

  it('checks the form, goes to the first wrong field, and sends nothing until it is right', async () => {
    const { calls, user, save, amount } = await openForm({});
    await user.type(amount, '12,500');
    await user.click(save());
    expect(screen.getByText('Enter an amount like 12500 or 12500.50')).toBeInTheDocument();
    expect(screen.getByText('Choose a payment mode')).toBeInTheDocument();
    await waitFor(() => expect(amount).toHaveFocus());
    expect(sent(calls, 'POST')).toHaveLength(0);
  });

  it('sends the amount as text, exactly as typed, with today in India as the date', async () => {
    const { calls, user, save, amount, onDone, onClose } = await openForm({ 'POST /invoices/i1/payments': { message: 'Payment added' } });
    await user.type(amount, '209600.00');
    await user.selectOptions(screen.getByLabelText(/Payment mode/), 'NEFT');
    await user.click(save());
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Payment added'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ amount: '209600.00', payment_date: today(), payment_mode: 'NEFT', transaction_reference: null, remarks: null }]);
  });

  it('keeps the form open with what the server refused', async () => {
    const { user, save, amount, onDone, onClose } = await openForm({
      'POST /invoices/i1/payments': refused(422, 'Invalid', [{ field: 'body.amount', message: 'The amount is more than the ₹2,09,600.00 outstanding' }]),
    });
    await user.type(amount, '300000');
    await user.selectOptions(screen.getByLabelText(/Payment mode/), 'CHEQUE');
    await user.click(save());
    expect(await screen.findByText('The amount is more than the ₹2,09,600.00 outstanding')).toBeInTheDocument();
    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveValue('300000');
    expect(onDone).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('generating an invoice', () => {
  const clients = { 'GET /clients': { data: [{ id: 'c1', name: 'First Client', engagement_order: 'TEST/WO/02 dated 03/12/2026' }, { id: 'c2', name: 'Second Client', engagement_order: 'TEST/WO/22 dated 04/12/2026' }, { id: 'c3', name: 'Third Client', engagement_order: null }] } };
  const references = { client_id: null, client: { id: 'c1', name: 'First Client' }, engagement_order: 'TEST/WO/01 dated 01/12/2026', client_engagement_order: null, client_po_number: 'TEST/PO/1', client_po_date: '2026-12-02', purchase_order: null };
  const details = {
    ...clients,
    ...next,
    'GET /batch-milestones/m1/details': {
      data: {
        milestone: { id: 'm1', name: 'Training Commencement', percentage: '50.00' }, quantities: { invoice: 28, limit: 30 }, amounts: { taxable: '280000.00', gst: '50400.00', total: '330400.00' }, sac_code: '999999', references,
      },
    },
  };

  it('shows the amounts of the server first; a double click makes one invoice', async () => {
    let answer: () => void = () => undefined;
    const calls = serve({ ...me, ...details, 'POST /batch-milestones/m1/invoices': () => new Promise((r) => { answer = () => r({ message: 'Invoice generated', data: { invoice_number: 'INV/2026-27/0007' } }); }) });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Generate the invoice for FSD-001, M1' }));
    expect(await dialog.findByText('₹3,30,400.00')).toBeInTheDocument();
    expect(dialog.getByText('28')).toBeInTheDocument();
    expect(dialog.getByText('999999')).toBeInTheDocument();
    expect(dialog.queryByText(/No SAC code is set/)).not.toBeInTheDocument();
    /* What it prints, to be checked first. */
    expect(dialog.getByLabelText(/Batch-wise Order number/)).toHaveValue('TEST/PO/1');
    expect(dialog.getByLabelText(/Batch-wise Order date/)).toHaveValue('2026-12-02');
    expect(dialog.getByLabelText(/Engagement Order/)).toHaveValue('TEST/WO/01 dated 01/12/2026');
    /* The count may not be changed without the permission. */
    expect(dialog.getByLabelText(/Students to invoice/)).toBeDisabled();
    /* Enter on the dialog as it opens must not make an invoice. */
    expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.dblClick(dialog.getByRole('button', { name: 'Generate invoice' }));
    expect(dialog.getByRole('button', { name: 'Please wait…' })).toBeDisabled();
    answer();
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Invoice generated: INV/2026-27/0007', expect.anything()));
    /* With the total that was shown, so nobody issues another amount unseen. */
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ expected_total: '330400.00' }]);
  });

  it('fills in the next number and today; both can be changed, and are checked before anything is sent', async () => {
    const calls = serve({ ...me, ...details, 'POST /batch-milestones/m1/invoices': { message: 'Invoice generated', data: { invoice_number: 'TEST/77' } } });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const number = await screen.findByLabelText(/^Invoice No\./);
    const day = screen.getByLabelText(/^Invoice date/);
    await waitFor(() => expect(number).toHaveValue('INV/2026-27/0007'));
    expect(day).toHaveValue(today());
    /* Another financial year has its own numbers; an untouched number follows. */
    fireEvent.change(day, { target: { value: '2026-03-10' } });
    await waitFor(() => expect(number).toHaveValue('INV/2025-26/0003'));
    fireEvent.change(day, { target: { value: '2026-02-28' } });
    await userEvent.clear(number);
    await userEvent.type(number, 'TEST_77');
    await userEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
    expect(screen.getByText('The invoice date cannot be before 01/03/2026, the day this milestone was reached')).toBeInTheDocument();
    expect(screen.getByText(/^Enter at most 16 characters/)).toBeInTheDocument();
    expect(sent(calls, 'POST')).toHaveLength(0);
    fireEvent.change(day, { target: { value: '2026-03-11' } });
    await userEvent.clear(number);
    await userEvent.type(number, 'TEST/77');
    await userEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent(calls, 'POST')[0]!.body).toEqual({ expected_total: '330400.00', invoice_number: 'TEST/77', invoice_date: '2026-03-11' });
  });

  it('says before issuing when no SAC code will be printed', async () => {
    const data = { ...details['GET /batch-milestones/m1/details'].data, sac_code: null };
    serve({ ...me, ...next, ...clients, 'GET /batch-milestones/m1/details': { data } });
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText(/No SAC code is set, so the invoice is printed without one/)).toBeInTheDocument();
  });

  it('stays open and gives the reason when it is refused', async () => {
    serve({ ...me, ...details, 'POST /batch-milestones/m1/invoices': refused(409, 'This milestone already has an invoice.') });
    const onClose = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={onClose} onDone={vi.fn()} />);
    await screen.findByText('₹3,30,400.00');
    await userEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This milestone already has an invoice.');
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks for what the invoice would print empty; what fills it needs no reason', async () => {
    const data = { ...details['GET /batch-milestones/m1/details'].data, references: { ...references, engagement_order: null, client_engagement_order: 'TEST/WO/02 dated 03/12/2026', client_po_number: null, client_po_date: null } };
    const calls = serve({ ...me, ...next, ...clients, 'GET /batch-milestones/m1/details': { data }, 'POST /batch-milestones/m1/invoices': { message: 'Invoice generated', data: { invoice_number: 'INV/2026-27/0008' } } });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const dialog = within(await screen.findByRole('alertdialog'));
    /* The client's engagement order is printed when the batch has none. */
    expect(await dialog.findByLabelText(/Engagement Order/)).toHaveValue('TEST/WO/02 dated 03/12/2026');
    expect(dialog.getByText(/The one of the client\./)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    expect(await dialog.findByText('Enter the Batch-wise Order number: it is printed on the invoice')).toBeInTheDocument();
    expect(sent(calls, 'POST')).toHaveLength(0);
    await userEvent.type(dialog.getByLabelText(/Batch-wise Order number/), 'TEST/PO/7');
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    expect(await dialog.findByText('Enter the date of the Batch-wise Order: it is printed on the invoice')).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText(/Batch-wise Order date/), '2026-12-05');
    expect(dialog.queryByLabelText(/Reason/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Invoice generated: INV/2026-27/0008', expect.anything()));
    /* Only what was entered goes with it. */
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ expected_total: '330400.00', client_po_number: 'TEST/PO/7', client_po_date: '2026-12-05' }]);
  });

  it('fills in the last Batch-wise Order where the batch has none, to keep or change', async () => {
    const data = { ...details['GET /batch-milestones/m1/details'].data, references: { ...references, client_po_number: null, client_po_date: null, suggested_batch_order: { number: 'TEST/BO/1', date: '2026-12-16' } } };
    const calls = serve({ ...me, ...next, ...clients, 'GET /batch-milestones/m1/details': { data }, 'POST /batch-milestones/m1/invoices': { message: 'Invoice generated', data: { invoice_number: 'INV/2026-27/0012' } } });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const dialog = within(await screen.findByRole('alertdialog'));
    const number = await dialog.findByLabelText(/Batch-wise Order number/);
    expect(number).toHaveValue('TEST/BO/1');
    expect(dialog.getByLabelText(/Batch-wise Order date/)).toHaveValue('2026-12-16');
    expect(dialog.getByText(/Filled in from the last batch that has one/)).toBeInTheDocument();
    await userEvent.type(number, '-A');
    expect(dialog.queryByLabelText(/Reason/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([expect.objectContaining({ client_po_number: 'TEST/BO/1-A', client_po_date: '2026-12-16' })]);
  });

  it('takes the engagement order from the client chosen, on the amount for that client', async () => {
    const data = { ...details['GET /batch-milestones/m1/details'].data, references: { ...references, engagement_order: null, client_engagement_order: 'TEST/WO/02 dated 03/12/2026' } };
    const calls = serve({
      ...me, ...next, ...clients, 'GET /batch-milestones/m1/details': { data },
      'GET /batch-milestones/m1/quantity-preview': { data: { quantity: 28, limit: 30, exceeds_limit: false, amounts: { taxable: '280000.00', gst: '50400.01', total: '330400.01' } } },
      'POST /batch-milestones/m1/invoices': { message: 'Invoice generated', data: { invoice_number: 'INV/2026-27/0010' } },
    });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const dialog = within(await screen.findByRole('alertdialog'));
    const client = await dialog.findByLabelText(/^Client/);
    await dialog.findByRole('option', { name: 'Third Client' });
    expect(client).toHaveValue('c1');
    const order = dialog.getByLabelText(/Engagement Order/);
    /* A client without one: it is asked for, never left as the order of another client. */
    await userEvent.selectOptions(client, 'Third Client');
    expect(order).toHaveValue('');
    expect(dialog.getByText(/This client has no engagement order saved/)).toBeInTheDocument();
    await userEvent.selectOptions(client, 'Second Client');
    expect(order).toHaveValue('TEST/WO/22 dated 04/12/2026');
    expect(await dialog.findByText('₹3,30,400.01')).toBeInTheDocument();
    expect(sent(calls, 'GET', '/batch-milestones/m1/quantity-preview').at(-1)!.query).toMatchObject({ quantity: '28', client_id: 'c2' });
    expect(dialog.queryByLabelText(/Reason/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ expected_total: '330400.01', client_id: 'c2' }]);
  });

  it('fills in the order of the client over one typed for the batch, without asking for a reason', async () => {
    const data = { ...details['GET /batch-milestones/m1/details'].data, references: { ...references, engagement_order: 'TYPED/1', client_engagement_order: 'TEST/WO/02 dated 03/12/2026' } };
    const calls = serve({ ...me, ...next, ...clients, 'GET /batch-milestones/m1/details': { data }, 'POST /batch-milestones/m1/invoices': { message: 'Invoice generated', data: { invoice_number: 'INV/2026-27/0011' } } });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const dialog = within(await screen.findByRole('alertdialog'));
    const order = await dialog.findByLabelText(/Engagement Order/);
    expect(order).toHaveValue('TEST/WO/02 dated 03/12/2026');
    await userEvent.type(order, ' X');
    expect(dialog.getByLabelText(/Reason/)).toBeInTheDocument();
    await userEvent.type(order, '{Backspace}{Backspace}');
    expect(dialog.queryByLabelText(/Reason/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ expected_total: '330400.00', engagement_order: 'TEST/WO/02 dated 03/12/2026' }]);
  });

  it('changes the student count and an order with one reason, and issues on the new amount', async () => {
    const calls = serve({
      'GET /auth/me': { data: person('Kiran', 'invoices.generate', 'invoices.update_quantity') },
      ...details,
      'GET /batch-milestones/m1/quantity-preview': { data: { quantity: 25, limit: 30, exceeds_limit: false, current: { quantity: 28, taxable: '280000.00', gst: '50400.00', total: '330400.00' }, amounts: { taxable: '250000.00', gst: '45000.00', total: '295000.00' } } },
      'POST /batch-milestones/m1/invoices': { message: 'Invoice generated', data: { invoice_number: 'INV/2026-27/0009' } },
    });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const dialog = within(await screen.findByRole('alertdialog'));
    const students = await dialog.findByLabelText(/Students to invoice/);
    await userEvent.clear(students);
    await userEvent.type(students, '25');
    expect(await dialog.findByText('₹2,95,000.00')).toBeInTheDocument();
    const order = dialog.getByLabelText(/Batch-wise Order number/);
    await userEvent.clear(order);
    await userEvent.type(order, 'TEST/PO/2');
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    expect(await dialog.findByText('Reason is required (at least 3 characters)')).toBeInTheDocument();
    expect(sent(calls, 'POST')).toHaveLength(0);
    await userEvent.type(dialog.getByLabelText(/Reason/), 'Three left; the order was renumbered');
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Invoice generated: INV/2026-27/0009', expect.anything()));
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ expected_total: '295000.00', quantity: 25, client_po_number: 'TEST/PO/2', reason: 'Three left; the order was renumbered' }]);
  });
});

describe('the table of courses and milestones', () => {
  const amounts = (n: number) => ({ taxable: `${n * 5000}.00`, gst: `${n * 900}.00`, total: `${n * 5900}.00` });
  const milestone = (n: number, over: object = {}) => ({
    id: `m${n}`, sequence: n, code: `M${n}`, name: ['First day', 'Fifteenth day', 'Placement'][n - 1], percentage: ['50.00', '40.00', '10.00'][n - 1], status: 'NOT_DUE', can_generate: false,
    blockers: ['Not due before 15/01/2099'], expected_date: '2099-01-15', invoice_quantity: 30, not_eligible_reason: null, amounts: amounts(30), quantity_change: null, invoice: null, ...over,
  });
  const course = (milestones: object[], over: object = {}) => ({
    id: 'b1', name: 'Batch 1', external_code: 'IPP-B-0001', external_started_at: '2027-01-01T05:00:00.000Z', status: 'APPROVED', program_name: 'Program', course_name: 'Web Development', annexure_code: 'ANNEXURE_3', annexure_name: 'Annexure 3', batch_quantity: 30, approved_quantity: 28,
    quantity_limit: 30, start_date: '2027-01-01', end_date: '2027-03-31', centre_name: 'Sample Centre', milestones, ...over,
  });
  const totals = { ready: 1, invoiced: '0.00', received: '0.00', receivable: '0.00', overdue: '0.00' };
  const meta = { page: 1, limit: 20, total: 1, totalPages: 1, max_milestones: 3, totals };
  const ready = { status: 'DUE', can_generate: true, blockers: [], expected_date: '2027-01-01' };
  const user = person('Meera', 'invoices.view', 'invoices.generate', 'invoices.update_quantity', 'payments.add');
  const detailsOf = (n: number) => ({
    milestone: { id: 'm1', code: 'M1', name: 'First day', percentage: '50.00' }, batch: { id: 'b1', name: 'Batch 1' }, quantities: { original: 30, approved: 30, invoice: n, source: 'DEFAULT', limit: 30 }, amounts: amounts(n), sac_code: '999293',
    references: { client_id: null, client: { id: 'c1', name: 'First Client' }, engagement_order: 'TEST/WO/01', client_engagement_order: null, client_po_number: 'TEST/PO/1', client_po_date: '2027-01-01', purchase_order: null },
  });

  it('has batch with its code, course, dates and students in one column, and one column per milestone; only a reached milestone can be generated', async () => {
    serve({ 'GET /auth/me': { data: user }, 'GET /invoicing/batches': { data: [course([milestone(1, ready), milestone(2), milestone(3)]), course([milestone(1, { id: 'x1' })], { id: 'b2', name: 'Batch 2', external_code: null, approved_quantity: null, external_started_at: null })], meta } });
    show(<InvoicingGrid />);
    expect((await screen.findAllByRole('columnheader')).map((h) => h.textContent)).toEqual(['Batch', 'Milestone 1', 'Milestone 2', 'Milestone 3']);
    /* A batch entered by hand has no code and did not start elsewhere. */
    const cells = screen.getAllByRole('row').slice(1).map((r) => [...(r as HTMLTableRowElement).cells[0]!.firstElementChild!.children].map((x) => x.textContent));
    expect(cells).toEqual([
      ['IPP-B-0001', 'Batch 1', 'Web Development', 'Sample Centre, Annexure 3', 'Start: 01/01/2027', 'End: 31/03/2027', 'Students: 28 of 30', 'Started there: 01/01/2027, 10:30'],
      ['Batch 2', 'Web Development', 'Sample Centre, Annexure 3', 'Start: 01/01/2027', 'End: 31/03/2027', 'Students: 30'],
    ]);
    expect(screen.getByRole('button', { name: 'Generate invoice: M1, IPP-B-0001 · Batch 1' })).toBeEnabled();
    const second = screen.getByRole('button', { name: 'Generate invoice: M2, IPP-B-0001 · Batch 1' });
    /* What is due is red; what is not due yet is not. */
    expect(screen.getByText('Due', { selector: '.badge' })).toHaveClass('red');
    expect(screen.getAllByText('Not Due', { selector: '.badge' })[0]).not.toHaveClass('red');
    expect(second).toBeDisabled();
    expect(second).toHaveAccessibleDescription('Enabled on 15/01/2099');
    expect(screen.getAllByText('₹1,77,000.00')).toHaveLength(4);
    /* Another Annexure may have fewer milestones. */
    expect(screen.getAllByText('No milestone')).toHaveLength(2);
    expect(within(screen.getByRole('group', { name: 'Totals of the courses shown' })).getByText('Ready to generate').nextSibling).toHaveTextContent('1');
  });

  it('says whether the batch has ended where it comes from, and is filtered by centre', async () => {
    const calls = serve({
      'GET /auth/me': { data: user },
      ...next,
      'GET /centres': { data: [{ id: 'n1', name: 'Pune', district_name: 'Pune' }, { id: 'n2', name: 'City', code: 'A', district_name: 'Nashik' }, { id: 'n3', name: 'City', code: 'B', district_name: 'Satara' }] },
      'GET /invoicing/batches': {
        data: [course([milestone(1)], { end_from: 'IPP', external_ended_at: null }), course([milestone(1)], { id: 'b2', name: 'Batch 2', end_from: 'IPP', external_ended_at: '2027-03-31T10:00:00.000Z' }), course([milestone(1)], { id: 'b3', name: 'Batch 3', end_from: null, external_ended_at: null })],
        meta,
      },
    });
    show(<InvoicingGrid />);
    await screen.findAllByRole('row');
    expect(screen.getAllByText(/^End: /).map((x) => x.textContent)).toEqual(['End: 31/03/2027, not ended yet', 'End: 31/03/2027, ended', 'End: 31/03/2027']);
    const centre = await screen.findByLabelText('Centre');
    expect(within(centre).getAllByRole('option').map((o) => o.textContent)).toEqual(['All centres', 'Pune', 'City, Nashik', 'City, Satara']);
    await userEvent.selectOptions(centre, 'City, Satara');
    await waitFor(() => expect(sent(calls, 'GET', '/invoicing/batches').at(-1)!.query).toMatchObject({ centre_id: 'n3' }));
  });

  it('changes only the student count, shows the new amount first, and then who changed it', async () => {
    let n = 30;
    const calls = serve({
      'GET /auth/me': { data: user },
      ...next,
      'GET /invoicing/batches': () => ({
        data: [course([milestone(1, { ...ready, invoice_quantity: n, amounts: amounts(n), quantity_change: n === 30 ? null : { changes: 1, previous_quantity: 30, new_quantity: n, changed_by_name: 'Meera', changed_at: '2027-01-02T05:00:00.000Z' } })])],
        meta,
      }),
      'GET /batch-milestones/m1/details': () => ({ data: detailsOf(n) }),
      'GET /batch-milestones/m1/quantity-preview': { data: { quantity: 28, limit: 30, exceeds_limit: false, current: { quantity: 30, ...amounts(30) }, amounts: amounts(28) } },
      'PATCH /batch-milestones/m1/invoice-quantity': () => {
        n = 28;
        return { message: 'Invoice quantity changed' };
      },
      'GET /batch-milestones/m1/quantity-history': { data: [{ id: 1, previous_quantity: 30, new_quantity: 28, previous_total: '177000.00', new_total: '165200.00', exceeds_limit: false, reason: 'Two did not join', changed_by_name: 'Meera', changed_at: '2027-01-02T05:00:00.000Z' }] },
    });
    show(<InvoicingGrid />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change the student count: M1, IPP-B-0001 · Batch 1' }));
    const students = await screen.findByLabelText(/Students to invoice/);
    await userEvent.clear(students);
    await userEvent.type(students, '28');
    expect(await screen.findByText('New (28)')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Reason/), 'Two did not join');
    await userEvent.click(screen.getByRole('button', { name: 'Save and recalculate' }));
    expect((await screen.findAllByText('₹1,65,200.00')).length).toBeGreaterThan(0);
    expect(sent(calls, 'PATCH').map((c) => c.body)).toEqual([{ quantity: 28, reason: 'Two did not join' }]);
    expect(sent(calls, 'POST')).toHaveLength(0);
    await userEvent.click(await screen.findByRole('button', { name: 'Student count log: M1, IPP-B-0001 · Batch 1' }));
    expect(await screen.findByText('Two did not join')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Meera' })).toBeInTheDocument();
  });

  it('shows the invoice just generated, to download it at once', async () => {
    const issued = { id: 'i9', invoice_number: 'INV/26-27/0009', invoice_date: '2027-01-02', due_date: '2027-02-01', total_amount: '177000.00', received: '0.00', outstanding: '177000.00' };
    let done = false;
    const calls = serve({
      'GET /auth/me': { data: person('Meera', 'invoices.view', 'invoices.generate', 'invoices.download') },
      ...next,
      'GET /invoicing/batches': () => ({ data: [course([milestone(1, done ? { status: 'GENERATED', blockers: [], invoice: issued } : ready)])], meta }),
      'GET /batch-milestones/m1/details': { data: detailsOf(30) },
      'POST /batch-milestones/m1/invoices': () => {
        done = true;
        return { message: 'Invoice generated', data: issued };
      },
    });
    show(<InvoicingGrid />);
    await userEvent.click(await screen.findByRole('button', { name: 'Generate invoice: M1, IPP-B-0001 · Batch 1' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await dialog.findByText('₹1,77,000.00');
    await userEvent.click(dialog.getByRole('button', { name: 'Generate invoice' }));
    const pdf = within(await screen.findByRole('dialog', { name: 'Tax invoice INV/26-27/0009' }));
    await waitFor(() => expect(pdf.getByRole('button', { name: 'Download PDF' })).toBeEnabled());
    expect(sent(calls, 'GET', '/invoices/i9/download')).toHaveLength(1);
    await userEvent.click(pdf.getByRole('button', { name: 'Download Word' }));
    await waitFor(() => expect(sent(calls, 'GET', '/invoices/i9/download')[1]!.query).toEqual({ format: 'docx' }));
    await userEvent.click(pdf.getAllByRole('button', { name: 'Close' }).at(-1)!);
    /* And later from the table. */
    expect(await screen.findByRole('button', { name: 'Download Word: M1, IPP-B-0001 · Batch 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PDF: M1, IPP-B-0001 · Batch 1' })).toBeInTheDocument();
  });

  it('records the payment received against the invoice, in full with one click', async () => {
    let paid = false;
    const calls = serve({
      'GET /auth/me': { data: user },
      ...next,
      ...settings,
      'GET /invoicing/batches': () => ({
        data: [course([milestone(1, { status: paid ? 'PAID' : 'GENERATED', blockers: [], amounts: null, invoice: { id: 'i1', invoice_number: 'INV/26-27/0001', invoice_date: '2027-01-01', due_date: '2027-01-31', total_amount: '177000.00', received: paid ? '177000.00' : '0.00', outstanding: paid ? '0.00' : '177000.00' } })])],
        meta,
      }),
      'POST /invoices/i1/payments': () => {
        paid = true;
        return { message: 'Payment added' };
      },
    });
    show(<InvoicingGrid />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payment received: M1, IPP-B-0001 · Batch 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Received in full' }));
    expect(screen.getByText('Full payment: nothing stays outstanding.')).toBeInTheDocument();
    await screen.findByRole('option', { name: 'NEFT' });
    await userEvent.selectOptions(screen.getByLabelText(/Payment mode/), 'NEFT');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(await screen.findByText('Payment added')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toMatchObject({ amount: '177000.00', payment_mode: 'NEFT' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Payment received/ })).not.toBeInTheDocument());
  });

  it('regenerates an invoice that is behind the present fee, with a reason and both amounts', async () => {
    let done = false;
    const regenerate = { previous_fee: '100.00', fee_per_student: '200.00', previous_quantity: 2, quantity: 2, taxable: '200.00', gst: '36.00', total: '236.00' };
    const issued = (over: object = {}) => ({ id: 'i1', invoice_number: 'INV/1', invoice_date: '2027-01-01', due_date: '2027-01-31', total_amount: '118.00', received: '0.00', outstanding: '118.00', ...over });
    const calls = serve({
      'GET /auth/me': { data: person('Asha', 'invoices.view', 'invoices.generate', 'invoices.cancel') },
      ...next,
      'GET /invoicing/batches': () => ({ data: [course([
        milestone(1, { status: 'GENERATED', blockers: [], amounts: null, regenerate: done ? null : regenerate, invoice: done ? issued({ id: 'i2', invoice_number: 'INV/2', total_amount: '236.00', outstanding: '236.00' }) : issued() }),
        milestone(2, { status: 'PARTIALLY_PAID', blockers: [], amounts: null, regenerate, invoice: issued({ id: 'i3', invoice_number: 'INV/3', received: '18.00', outstanding: '100.00' }) }),
      ])], meta }),
      'POST /invoices/i1/regenerate': () => { done = true; return { message: 'Invoice regenerated', data: { id: 'i2', invoice_number: 'INV/2' } }; },
    });
    show(<InvoicingGrid />);
    await userEvent.click(await screen.findByRole('button', { name: 'Regenerate invoice: M1, IPP-B-0001 · Batch 1' }));
    expect(screen.queryByRole('button', { name: 'Regenerate invoice: M2, IPP-B-0001 · Batch 1' })).not.toBeInTheDocument();
    expect(screen.getByText(/Reverse its payments to regenerate it/)).toBeInTheDocument();
    const dialog = within(await screen.findByRole('dialog', { name: 'Regenerate INV/1' }));
    expect(dialog.getByText('₹118.00 → ₹236.00')).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Regenerate invoice' }));
    expect(sent(calls, 'POST')).toHaveLength(0);
    await userEvent.type(dialog.getByLabelText(/^Reason/), 'Fee was corrected');
    await userEvent.click(dialog.getByRole('button', { name: 'Regenerate invoice' }));
    expect(await screen.findByText('Invoice regenerated: INV/2')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ reason: 'Fee was corrected', expected_total: '236.00' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Regenerate invoice/ })).not.toBeInTheDocument());
  });

  it('says from which day a disabled Generate invoice is enabled, and what else it waits for', async () => {
    const end = 'The batch has not ended in IPP yet';
    serve({ 'GET /auth/me': { data: user }, 'GET /invoicing/batches': { data: [course([
      milestone(1, { expected_date: '2099-03-29', blockers: [end, 'Not due before 29/03/2099'] }),
      milestone(2, { status: 'DUE', expected_date: '2026-01-15', blockers: [end] }),
      milestone(3, { expected_date: null, blockers: ['The expected date cannot be calculated yet', 'Waits for the invoice of M2'] }),
    ])], meta } });
    show(<InvoicingGrid />);
    const button = (n: number) => screen.getByRole('button', { name: `Generate invoice: M${n}, IPP-B-0001 · Batch 1` });
    await screen.findByText('Enabled on 29/03/2099');
    for (const n of [1, 2, 3]) expect(button(n)).toBeDisabled();
    expect(button(1)).toHaveAccessibleDescription(/^Enabled on 29\/03\/2099, if by then this is done:\s*The batch has not ended in IPP yet$/);
    expect(button(2)).toHaveAccessibleDescription(/^Date reached: 15\/01\/2026\. Enabled once this is done:\s*The batch has not ended in IPP yet$/);
    expect(button(3)).toHaveAccessibleDescription('The expected date cannot be calculated yet and 1 more');
  });

  it('only shows the figures to a role that may only look', async () => {
    serve({ 'GET /auth/me': { data: person('Nisha', 'invoices.view') }, 'GET /invoicing/batches': { data: [course([milestone(1, ready)])], meta } });
    show(<InvoicingGrid />);
    expect(await screen.findByText('₹1,77,000.00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generate|Change|Payment/ })).not.toBeInTheDocument();
  });
});
