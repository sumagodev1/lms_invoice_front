import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { token } from '../src/api';
import { homeOf } from '../src/session';
import { person, refused, serve } from './server';

const open = (at = '/') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <App />
    </MemoryRouter>,
  );
const signIn = async (email: string) => {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText(/Email/), email);
  await user.type(screen.getByLabelText(/^Password/), 'made-up');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
};
const payer = person('Kiran', 'payments.view_history', 'invoices.view');
const office = person('Ravi', 'batches.view', 'masters.view');
const entries = async () => within(await screen.findByRole('navigation', { name: 'Sections' })).getAllByRole('link').map((a) => a.textContent);

describe('the first page of each role', () => {
  it('follows what the role may do', () => {
    expect(homeOf(person('Admin', 'management_dashboard.view', 'invoicing_dashboard.view', 'invoices.view', 'invoices.generate'))).toBe('/invoicing/batches');
    expect(homeOf(person('Payer', 'invoicing_dashboard.view', 'invoices.view', 'payments.add'))).toBe('/invoicing');
    expect(homeOf(person('Management', 'management_dashboard.view', 'invoicing_dashboard.view', 'invoices.view'))).toBe('/dashboard');
    expect(homeOf(payer)).toBe('/invoicing/batches');
    expect(homeOf(person('Nobody'))).toBe('/account');
  });
});

describe('signing in and out', () => {
  it('asks for both fields before it asks the server', async () => {
    const calls = serve({});
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('shows what the server says about a wrong password', async () => {
    serve({ 'POST /auth/login': refused(401, 'The email or password is not correct.') });
    open();
    await signIn('kiran@example.test');
    expect(await screen.findByText('The email or password is not correct.')).toBeInTheDocument();
    expect(token.get()).toBeNull();
  });

  it('opens the page that was asked for, after signing in', async () => {
    serve({ 'POST /auth/login': { data: { token: 't', user: payer } } });
    open('/payments');
    await signIn('kiran@example.test');
    expect(await screen.findByRole('heading', { name: 'Payments', level: 1 })).toBeInTheDocument();
    expect(token.get()).toBe('t');
  });

  it('whoever signs in after a sign-out starts on their own first page', async () => {
    const calls = serve({ 'GET /auth/me': { data: payer }, 'POST /auth/login': { data: { token: 't2', user: office } }, 'POST /auth/logout': { message: 'Signed out' } });
    token.set('t1');
    open('/payments');
    await userEvent.click(await screen.findByRole('button', { name: /Sign out/ }));
    expect(token.get()).toBeNull();
    /* The server is told, for the audit log. */
    expect(calls.filter((c) => c.path === '/auth/logout').map((c) => c.auth)).toEqual(['Bearer t1']);
    expect(screen.queryByText(/session has ended/)).not.toBeInTheDocument();
    await signIn('ravi@example.test');
    expect(await screen.findByRole('heading', { name: 'Batch Management', level: 1 })).toBeInTheDocument();
  });

  it('an expired session leads to the sign-in page and says why', async () => {
    serve({ 'GET /auth/me': refused(401, 'Expired') });
    token.set('old');
    open('/payments');
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeInTheDocument();
  });

  it('a server that is away does not sign anyone out', async () => {
    let up = false;
    serve({ 'GET /auth/me': () => (up ? { data: payer } : refused(503, 'The service is starting.')) });
    token.set('t');
    open('/payments');
    expect(await screen.findByText('The service is starting.')).toBeInTheDocument();
    expect(token.get()).toBe('t');
    up = true;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Payments', level: 1 })).toBeInTheDocument();
  });
});

describe('what a role sees', () => {
  it('the menu has only its own pages', async () => {
    serve({ 'GET /auth/me': { data: payer } });
    token.set('t');
    open('/payments');
    expect(await entries()).toEqual(['Course Invoicing', 'Invoices', 'Payments']);
  });

  it('a page of another role is refused in words, and asks the server for nothing', async () => {
    const calls = serve({ 'GET /auth/me': { data: payer } });
    token.set('t');
    open('/config/financials');
    expect(await screen.findByRole('heading', { name: 'You do not have access to this page' })).toBeInTheDocument();
    /* Only who they are, and the count of the bell in the frame. */
    expect(calls.map((c) => c.path)).toEqual(['/auth/me', '/notifications/unread']);
    await waitFor(() => expect(document.title).toBe('No access · SARTHI Invoicing'));
  });

  it('an unknown address says so', async () => {
    serve({ 'GET /auth/me': { data: payer } });
    token.set('t');
    open('/no/such/page');
    expect(await screen.findByRole('heading', { name: 'This page does not exist' })).toBeInTheDocument();
  });
});
