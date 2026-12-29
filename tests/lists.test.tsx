import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api';
import { Failure } from '../src/components/ui';
import { InvoiceList } from '../src/pages/invoices';
import { person, refused, sent, serve, show } from './server';

const me = { 'GET /auth/me': { data: person('Meera', 'invoices.view', 'batches.view') } };
const programs = { 'GET /programs': { data: [{ id: 'p1', name: 'Digital Skills' }] }, 'GET /courses': { data: [{ id: 'k1', name: 'Web Development' }] } };
const pages = { 'GET /invoices': { data: [], meta: { page: 3, limit: 25, total: 80, totalPages: 4 } } };
const address = () => screen.getByTestId('address').textContent;
const last = (calls: ReturnType<typeof serve>) => sent(calls, 'GET', '/invoices').at(-1)!.query;

describe('the filters of a list', () => {
  it('are read from the address, so a list can be shared and Back returns to it', async () => {
    const calls = serve({ ...me, ...programs, ...pages });
    show(<InvoiceList />, '/invoices?program_id=p1&page=3');
    await waitFor(() => expect(last(calls)).toMatchObject({ program_id: 'p1', page: '3' }));
    expect(await screen.findByLabelText('Program')).toHaveValue('p1');
  });

  it('go to the address and back to page 1; another program forgets the course', async () => {
    const calls = serve({ ...me, ...programs, ...pages });
    show(<InvoiceList />, '/invoices?program_id=p1&course_id=k1&page=3');
    await screen.findByRole('option', { name: 'Digital Skills' });
    await userEvent.selectOptions(screen.getByLabelText('Program'), '');
    await waitFor(() => expect(address()).toBe('/invoices'));
    await waitFor(() => expect(last(calls)).not.toHaveProperty('course_id'));
    expect(last(calls)).not.toHaveProperty('program_id');
  });

  it('a search waits until the typing stops', async () => {
    const calls = serve({ ...me, ...programs, ...pages });
    show(<InvoiceList />, '/invoices');
    await screen.findByLabelText('Program');
    const before = sent(calls, 'GET', '/invoices').length;
    await userEvent.type(screen.getByLabelText('Search invoice, batch ID or name'), 'FSD');
    await waitFor(() => expect(last(calls)).toMatchObject({ search: 'FSD' }));
    expect(sent(calls, 'GET', '/invoices').length - before).toBe(1);
  });

  it('can all be cleared at once', async () => {
    serve({ ...me, ...programs, ...pages });
    show(<InvoiceList />, '/invoices?program_id=p1&search=FSD');
    await userEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(address()).toBe('/invoices'));
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('the pages go to the address', async () => {
    serve({ ...me, ...programs, ...pages });
    show(<InvoiceList />, '/invoices?page=3');
    expect(await screen.findByText('51–75 of 80')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(address()).toBe('/invoices?page=4');
  });
});

describe('what the server refused', () => {
  it('points to marked fields only when there are some, and lists the rest', () => {
    const error = new ApiError('Invalid', 422, 'X', [{ field: 'body.name', message: 'Name is too short' }, { field: 'file', message: 'The file must be a PDF' }]);
    const { container, rerender } = render(<Failure error={error} shown={['name']} />);
    expect(container).toHaveTextContent('Please correct the fields marked below.The file must be a PDF');
    rerender(<Failure error={error} />);
    expect(container).toHaveTextContent('This was not accepted:Name is too shortThe file must be a PDF');
  });
});

describe('a list that cannot be loaded', () => {
  it('says why and can be tried again', async () => {
    let up = false;
    serve({ ...me, ...programs, 'GET /invoices': () => (up ? { data: [], meta: { page: 1, limit: 25, total: 0, totalPages: 0 } } : refused(500, 'Something went wrong on the server.')) });
    show(<InvoiceList />, '/invoices');
    expect(await screen.findByText('Something went wrong on the server.')).toBeInTheDocument();
    up = true;
    await userEvent.click(screen.getByRole('button', { name: /again/i }));
    await waitFor(() => expect(screen.queryByText('Something went wrong on the server.')).not.toBeInTheDocument());
  });
});
