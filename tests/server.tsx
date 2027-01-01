import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import { token } from '../src/api';
import { ToastProvider } from '../src/components/ui';
import { RequireUser, SessionProvider } from '../src/session';
import type { Permission, Profile } from '../src/types';

/*
 * A stand-in for invoice_api: each "METHOD /path" answers in the API's own envelope. A GET that a test does not name answers
 * an empty list (an Annexure: no table), so a page's filters load; any other call it does not name fails the test.
 */
export interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  auth: string | null;
}
type Reply = { status?: number; message?: string; data?: unknown; meta?: unknown; error?: unknown };
type Route = Reply | ((call: Call) => Reply | Promise<Reply>);

export const refused = (status: number, message: string, details?: { field?: string; message: string }[]): Reply => ({ status, message, error: { code: 'X', details } });

export function serve(routes: Record<string, Route>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url, 'http://panel.test');
      const call: Call = {
        method: init.method ?? 'GET',
        path: u.pathname.replace('/api/v1', ''),
        query: Object.fromEntries(u.searchParams),
        body: typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? null),
        auth: (init.headers as Record<string, string>)?.Authorization ?? null,
      };
      calls.push(call);
      const route = routes[`${call.method} ${call.path}`] ?? (call.method === 'GET' && /^\/annexure-types\/[^/]+\/rows$/.test(call.path) ? { data: { table: null, rows: [] } } : call.method === 'GET' ? { data: [], meta: { page: 1, limit: 25, total: 0, totalPages: 0 } } : refused(500, `Not expected: ${call.method} ${call.path}`));
      const r = typeof route === 'function' ? await route(call) : route;
      const status = r.status ?? 200;
      return new Response(JSON.stringify({ success: status < 400, status, message: r.message ?? 'OK', data: r.data ?? null, meta: r.meta, error: r.error }), { status, headers: { 'Content-Type': 'application/json' } });
    }),
  );
  return calls;
}
export const sent = (calls: Call[], method: string, path?: string) => calls.filter((c) => c.method === method && (!path || c.path === path));

export const person = (name: string, ...permissions: string[]): Profile => ({
  id: name,
  name,
  email: `${name.toLowerCase()}@example.test`,
  role: { id: 'r', name: 'Tester', is_super: false },
  permissions: permissions as Permission[],
});

const Address = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
};

/* A part of the panel for a signed-in user; the test's routes must answer "GET /auth/me" with `me`. */
export function show(ui: ReactNode, at = '/') {
  token.set('a-token');
  return render(
    <MemoryRouter initialEntries={[at]}>
      <SessionProvider>
        <ToastProvider>
          <RequireUser>{ui}</RequireUser>
        </ToastProvider>
      </SessionProvider>
      <Address />
    </MemoryRouter>,
  );
}
