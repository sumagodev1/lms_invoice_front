/*
 * The invoicing API (invoice_api, /api/v1). One sign-in, a bearer token kept in this browser. Amounts arrive and are sent as
 * decimal text ("168000.00") and are never turned into numbers for arithmetic (format.ts).
 */
const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api/v1';
const TOKEN_KEY = 'sarthi.invoicing.token';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
export const token = {
  get: () => storage()?.getItem(TOKEN_KEY) ?? null,
  set: (t: string) => storage()?.setItem(TOKEN_KEY, t),
  clear: () => storage()?.removeItem(TOKEN_KEY),
};

export interface FieldError {
  /* Missing for a reason that is not about one field, such as what still stops an invoice. */
  field?: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly details: FieldError[] = [],
  ) {
    super(message);
  }
  /* Field errors by the bare field name: body.content.title → content.title. The first message of a field wins; a reason without a field gets a number (#1, #2, …). */
  fields(): Record<string, string> {
    const out: Record<string, string> = {};
    this.details.forEach((d, n) => {
      out[d.field === undefined ? `#${n + 1}` : d.field.replace(/^(body|query)\.?/, '')] ??= d.message;
    });
    return out;
  }
}

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');

let onUnauthorized: (() => void) | null = null;
/* Called when the server no longer accepts the session (expired, password changed, switched off). */
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

export type Query = Record<string, string | number | boolean | null | undefined>;
export const queryString = (query?: Query): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
export interface Answer<T, M = Record<string, unknown>> {
  data: T;
  meta?: M;
  message: string;
}

interface Envelope {
  message?: string;
  data?: unknown;
  meta?: unknown;
  error?: { code?: string; details?: FieldError[] };
}

async function send(method: string, path: string, query: Query | undefined, body: unknown, signal?: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const t = token.get();
  if (t) headers.Authorization = `Bearer ${t}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}${queryString(query)}`, { method, headers, body: payload, signal });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0, 'NETWORK');
  }
  if (res.ok) return res;
  const json = (await res.json().catch(() => null)) as Envelope | null;
  if (res.status === 401 && t) {
    token.clear();
    onUnauthorized?.();
  }
  throw new ApiError(json?.message ?? `The request failed (${res.status}).`, res.status, json?.error?.code, json?.error?.details);
}

async function call<T, M = Record<string, unknown>>(method: string, path: string, o: { query?: Query; body?: unknown; signal?: AbortSignal } = {}): Promise<Answer<T, M>> {
  const res = await send(method, path, o.query, o.body, o.signal);
  const json = (await res.json().catch(() => null)) as Envelope | null;
  if (!json) throw new ApiError('The server sent an answer this page cannot read. Please try again.', res.status, 'BAD_ANSWER');
  return { data: json.data as T, meta: json.meta as M | undefined, message: json.message ?? '' };
}

export const api = {
  get: <T, M = PageMeta>(path: string, query?: Query, signal?: AbortSignal) => call<T, M>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown) => call<T>('POST', path, { body }),
  put: <T>(path: string, body: unknown) => call<T>('PUT', path, { body }),
  patch: <T>(path: string, body: unknown) => call<T>('PATCH', path, { body }),
  del: <T>(path: string, body?: unknown) => call<T>('DELETE', path, { body }),
  upload: <T>(path: string, file: File, fields: Record<string, string> = {}) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', file);
    return call<T>('POST', path, { body: form });
  },
};

/* Tells the server that this user signs out, for the audit log. Signing out waits for nothing and goes on without a server. */
export function sayGoodbye(): void {
  const t = token.get();
  if (t) void fetch(`${BASE}/auth/logout`, { method: 'POST', headers: { Accept: 'application/json', Authorization: `Bearer ${t}` }, keepalive: true }).catch(() => undefined);
}

/* The file name a download answer gives (filename*, else filename), or the fallback. */
export function downloadName(disposition: string | null, fallback: string): string {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '');
  if (star) {
    try {
      return decodeURIComponent(star[1]!);
    } catch {
      /* the plain name */
    }
  }
  return /filename="([^"]+)"/i.exec(disposition ?? '')?.[1] ?? fallback;
}

/* A file behind the session, as a Blob (a PDF preview, a logo). */
export async function fetchFile(path: string, query?: Query, signal?: AbortSignal): Promise<{ blob: Blob; name: string }> {
  const res = await send('GET', path, query, undefined, signal);
  return { blob: await res.blob(), name: downloadName(res.headers.get('Content-Disposition'), 'download') };
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function download(path: string, query?: Query): Promise<void> {
  const f = await fetchFile(path, query);
  saveBlob(f.blob, f.name);
}
