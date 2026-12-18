import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { today } from '../src/format';
import { GenerateDialog } from '../src/pages/invoicing';
import { AddPayment } from '../src/pages/payments';
import { person, refused, sent, serve, show } from './server';

const me = { 'GET /auth/me': { data: person('Kiran', 'payments.add', 'invoices.generate') } };
const invoice = { id: 'i1', invoice_number: 'INV/2026-27/0004', total_amount: '259600.00', received: '50000.00', outstanding: '209600.00' };
const settings = (payment_allow_overpayment: boolean) => ({ 'GET /settings': { data: { payment_modes: ['NEFT', 'CHEQUE'], payment_allow_overpayment } } });

describe('recording a payment', () => {
  const openForm = async (routes: Parameters<typeof serve>[0]) => {
    const calls = serve({ ...me, ...settings(false), ...routes });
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
    expect(screen.getByText(/₹0\.01 more than what is outstanding\. The settings do not allow this\./)).toBeInTheDocument();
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
  const details = {
    'GET /batch-milestones/m1/details': {
      data: { milestone: { name: 'Training Commencement', percentage: '50.00' }, quantities: { invoice: 28 }, amounts: { taxable: '280000.00', gst: '50400.00', total: '330400.00' }, sac_code: '999999' },
    },
  };

  it('shows the amounts of the server first; a double click makes one invoice', async () => {
    let answer: () => void = () => undefined;
    const calls = serve({ ...me, ...details, 'POST /batch-milestones/m1/invoices': () => new Promise((r) => { answer = () => r({ message: 'Invoice generated', data: { invoice_number: 'INV/2026-27/0007' } }); }) });
    const onDone = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={onDone} />);
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Generate the invoice for FSD-001, M1?' }));
    expect(await dialog.findByText('₹3,30,400.00')).toBeInTheDocument();
    expect(dialog.getByText('28')).toBeInTheDocument();
    expect(dialog.getByText('999999')).toBeInTheDocument();
    expect(dialog.queryByText(/No SAC code is set/)).not.toBeInTheDocument();
    /* Enter on the dialog as it opens must not make an invoice. */
    expect(dialog.getByRole('button', { name: 'No, go back' })).toHaveFocus();
    await userEvent.dblClick(dialog.getByRole('button', { name: 'Generate invoice' }));
    expect(dialog.getByRole('button', { name: 'Please wait…' })).toBeDisabled();
    answer();
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Invoice generated: INV/2026-27/0007', expect.anything()));
    expect(sent(calls, 'POST')).toHaveLength(1);
  });

  it('says before issuing when no SAC code will be printed', async () => {
    const data = { ...details['GET /batch-milestones/m1/details'].data, sac_code: null };
    serve({ ...me, 'GET /batch-milestones/m1/details': { data } });
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText(/No SAC code is set, so the invoice is printed without one/)).toBeInTheDocument();
  });

  it('stays open and gives the reason when it is refused', async () => {
    serve({ ...me, ...details, 'POST /batch-milestones/m1/invoices': refused(409, 'This milestone already has an invoice.') });
    const onClose = vi.fn();
    show(<GenerateDialog milestoneId="m1" title="FSD-001, M1" onClose={onClose} onDone={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Generate invoice' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This milestone already has an invoice.');
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
