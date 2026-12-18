import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, downloadName, queryString, setUnauthorizedHandler, token } from '../src/api';
import { refused, serve } from './server';

const failure = async (p: Promise<unknown>): Promise<ApiError> => p.then(() => { throw new Error('It did not fail'); }, (e: unknown) => e as ApiError);

describe('the API client', () => {
  beforeEach(() => setUnauthorizedHandler(null));

  it('sends the session, leaves empty filters out, and hands on data, meta and message', async () => {
    token.set('abc');
    const calls = serve({ 'GET /invoices': { data: [1], meta: { page: 2 }, message: 'Found' } });
    const r = await api.get('/invoices', { status: 'OVERDUE', search: '', course_id: undefined, page: 2 });
    expect(r).toEqual({ data: [1], meta: { page: 2 }, message: 'Found' });
    expect(calls[0]).toMatchObject({ auth: 'Bearer abc', query: { status: 'OVERDUE', page: '2' } });
    expect(queryString({ a: null, b: '' })).toBe('');
  });

  it('gives the message for each field of a refused form', async () => {
    serve({ 'POST /batches': refused(422, 'Invalid', [{ field: 'body.name', message: 'Too short' }, { field: 'body.name', message: 'Second' }, { field: 'body.items.0.code', message: 'Required' }]) });
    const e = await failure(api.post('/batches', {}));
    expect(e.status).toBe(422);
    expect(e.fields()).toEqual({ name: 'Too short', 'items.0.code': 'Required' });
  });

  it('a session the server no longer accepts is removed and reported, once there was one', async () => {
    const ended = vi.fn();
    setUnauthorizedHandler(ended);
    serve({ 'GET /auth/me': refused(401, 'Expired'), 'POST /auth/login': refused(401, 'Wrong email or password') });
    /* A wrong password is not an ended session. */
    expect((await failure(api.post('/auth/login', {}))).message).toBe('Wrong email or password');
    expect(ended).not.toHaveBeenCalled();
    token.set('old');
    await failure(api.get('/auth/me'));
    expect(ended).toHaveBeenCalledOnce();
    expect(token.get()).toBeNull();
  });

  it('says so in plain words when the server cannot be reached or answers with something else', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect((await failure(api.get('/x'))).message).toMatch(/Could not reach the server/);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })));
    expect((await failure(api.get('/x'))).message).toMatch(/cannot read/);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Bad gateway', { status: 502 })));
    expect((await failure(api.get('/x'))).message).toBe('The request failed (502).');
  });

  it('a download keeps the name the server gave it', () => {
    expect(downloadName('attachment; filename="Invoice 1.pdf"', 'x')).toBe('Invoice 1.pdf');
    expect(downloadName(`attachment; filename="a.pdf"; filename*=UTF-8''Invoice%20%E2%82%B9.pdf`, 'x')).toBe('Invoice ₹.pdf');
    expect(downloadName(null, 'report.csv')).toBe('report.csv');
  });
});
