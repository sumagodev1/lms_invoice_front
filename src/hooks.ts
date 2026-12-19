import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, messageOf, queryString, type PageMeta, type Query } from './api';

export interface Loaded<T, M = PageMeta> {
  data: T | null;
  meta: M | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
  /* Shows an answer already at hand (a change returns the new record). */
  put: (data: T) => void;
}

/*
 * What a page shows, loaded from the API. `path` null = nothing to load yet. While it loads again (a filter, a reload) the
 * previous answer stays on screen; only the answer of the newest request is used.
 */
export function useLoad<T, M = PageMeta>(path: string | null, query?: Query): Loaded<T, M> {
  const key = path === null ? null : path + queryString(query);
  const [state, setState] = useState<{ path: string | null; data: T | null; meta?: M; error: ApiError | null; loading: boolean }>({ path: null, data: null, error: null, loading: key !== null });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (key === null) {
      setState({ path: null, data: null, error: null, loading: false });
      return undefined;
    }
    const stop = new AbortController();
    /* Another record (another path) starts empty; another filter keeps the old rows until the new ones are here. */
    setState((s) => (s.path === path ? { ...s, loading: true, error: null } : { path, data: null, error: null, loading: true }));
    api
      .get<T, M>(key, undefined, stop.signal)
      .then((r) => setState({ path, data: r.data, meta: r.meta, error: null, loading: false }))
      .catch((e: unknown) => {
        if (stop.signal.aborted) return;
        setState((s) => ({ ...s, path, error: e instanceof ApiError ? e : new ApiError(messageOf(e), 0), loading: false }));
      });
    return () => stop.abort();
  }, [key, path, turn]);
  const reload = useCallback(() => setTurn((t) => t + 1), []);
  const put = useCallback((data: T) => setState((s) => ({ ...s, data, error: null })), []);
  const fresh = state.path === path;
  return { data: fresh ? state.data : null, meta: fresh ? state.meta : undefined, error: fresh ? state.error : null, loading: state.loading || !fresh, reload, put };
}

/*
 * The filters of a list, kept in the address: Back returns to the same list, and the address can be shared. Changing a
 * filter goes back to page 1.
 */
export function useFilters<K extends string>(keys: readonly K[], defaults: Partial<Record<K, string>> = {}) {
  const [params, setParams] = useSearchParams();
  const text = params.toString();
  const values = useMemo(() => {
    const p = new URLSearchParams(text);
    return Object.fromEntries(keys.map((k) => [k, p.get(k) ?? defaults[k] ?? ''])) as Record<K, string>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = useCallback(
    (change: Partial<Record<K, string>>) =>
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          for (const [k, v] of Object.entries(change) as [K, string][]) {
            if (v && v !== defaults[k]) next.set(k, v);
            else if (defaults[k] && !v) next.set(k, '');
            else next.delete(k);
          }
          next.delete('page');
          return next;
        },
        { replace: true },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setParams],
  );
  const setPage = useCallback(
    (n: number) =>
      setParams((old) => {
        const next = new URLSearchParams(old);
        if (n > 1) next.set('page', String(n));
        else next.delete('page');
        return next;
      }),
    [setParams],
  );
  const clear = useCallback(
    () =>
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          for (const k of [...keys, 'page']) next.delete(k);
          return next;
        },
        { replace: true },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setParams],
  );
  const active = keys.some((k) => values[k] !== (defaults[k] ?? ''));
  return { values, set, clear, active, page, setPage };
}

/* A value that settles for a moment before it is used (a search being typed). */
export function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/* Runs one change at a time: whether it runs, and its failure. A second click while it runs does nothing. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const running = useRef(false);
  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      return await work();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(messageOf(e), 0));
      return undefined;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: useCallback(() => setError(null), []) };
}

/*
 * A count shown in the frame of every page (the bell, the lobby): asked again when the page changes, every minute while the
 * window is in view, and when something on the page says it changed (countsChanged).
 */
const CHANGED = 'sarthi:counts';
export const countsChanged = () => window.dispatchEvent(new Event(CHANGED));
export function useCount(path: string | null, at: string): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    let on = true;
    const ask = () => {
      if (document.visibilityState !== 'hidden')
        api
          .get<Record<string, number>>(path)
          .then((r) => on && setN(Object.values(r.data ?? {}).find((v) => typeof v === 'number') ?? 0))
          .catch(() => undefined);
    };
    ask();
    const t = setInterval(ask, 60_000);
    window.addEventListener(CHANGED, ask);
    return () => {
      on = false;
      clearInterval(t);
      window.removeEventListener(CHANGED, ask);
    };
  }, [path, at]);
  return n;
}

/* Asks for a list again every minute while the window is in view, so what others do (or the date) shows by itself. */
export function useEveryMinute(work: () => void, on = true) {
  const latest = useRef(work);
  latest.current = work;
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => document.visibilityState !== 'hidden' && latest.current(), 60_000);
    return () => clearInterval(t);
  }, [on]);
}

export function useTitle(title: string | null | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · SARTHI Invoicing` : 'SARTHI Invoicing';
  }, [title]);
}
