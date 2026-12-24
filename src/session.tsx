import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, ApiError, sayGoodbye, setUnauthorizedHandler, token } from './api';
import { useTitle } from './hooks';
import type { Permission, Profile } from './types';

/*
 * The signed-in user and what they may do. The panel hides what a user may not do; the server decides (PRD §3.6): every
 * endpoint checks the permission again.
 */
interface Session {
  user: Profile | null;
  loading: boolean;
  /* The server could not be reached when the page opened: the session may still be good. */
  failed: string | null;
  /* Signed out by the server (expired or ended), to say so on the sign-in page. */
  ended: boolean;
  /* Signed out by choice: whoever signs in next starts on their own first page, not on the page that was open. */
  left: boolean;
  signIn: (t: string, user: Profile) => void;
  renew: (t: string) => void;
  signOut: () => void;
  retry: () => void;
}
const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(() => !!token.get());
  const [failed, setFailed] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [left, setLeft] = useState(false);

  const load = useCallback(() => {
    if (!token.get()) return;
    setLoading(true);
    setFailed(null);
    api
      .get<Profile>('/auth/me')
      .then((r) => setUser(r.data))
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setFailed(e instanceof Error ? e.message : 'Could not load your account.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setEnded(true);
    });
    load();
    /* Signed out, or signed in as someone else, in another tab: this tab follows. */
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== 'sarthi.invoicing.token') return;
      if (!token.get()) {
        setLeft(true);
        setUser(null);
      } else load();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      setUnauthorizedHandler(null);
      window.removeEventListener('storage', onStorage);
    };
  }, [load]);

  const signIn = useCallback((t: string, u: Profile) => {
    token.set(t);
    setEnded(false);
    setLeft(false);
    setUser(u);
  }, []);
  const signOut = useCallback(() => {
    sayGoodbye();
    token.clear();
    setEnded(false);
    setLeft(true);
    setUser(null);
  }, []);
  const value = useMemo<Session>(
    () => ({ user, loading, failed, ended, left, signIn, renew: token.set, signOut, retry: load }),
    [user, loading, failed, ended, left, signIn, signOut, load],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx)!;

/* Whether the signed-in user has any of these permissions. */
export const allows = (user: Profile | null, ...any: Permission[]): boolean => !!user && any.some((p) => user.permissions.includes(p));
export function useCan(): (...any: Permission[]) => boolean {
  const { user } = useSession();
  return useCallback((...any: Permission[]) => allows(user, ...any), [user]);
}

/* The first page a user may open. */
const HOME: [Permission, string][] = [
  ['management_dashboard.view', '/dashboard'],
  ['invoicing_dashboard.view', '/invoicing'],
  ['invoices.view', '/invoicing/batches'],
  ['batches.view', '/batches'],
  ['payments.view_history', '/payments'],
  ['purchase_orders.view', '/purchase-orders'],
  ['reports.view', '/reports'],
  ['masters.view', '/masters/programs'],
  ['financial_config.view', '/config/financials'],
  ['milestone_config.view', '/config/annexures'],
  ['annexure_config.view', '/config/annexures'],
  ['po_templates.view', '/po-templates'],
  ['api_config.view', '/config/api'],
  ['settings.view', '/settings'],
  ['users_roles.view', '/users'],
  ['audit.view', '/audit'],
];
/* Those who issue invoices start on the table of courses and milestones, those who record payments on the invoicing dashboard,
   and management on theirs. */
export const homeOf = (user: Profile): string => {
  if (allows(user, 'invoices.view') && allows(user, 'invoices.generate')) return '/invoicing/batches';
  if (allows(user, 'invoicing_dashboard.view') && allows(user, 'payments.add')) return '/invoicing';
  return HOME.find(([p]) => allows(user, p))?.[1] ?? '/account';
};

export function RequireUser({ children }: { children: ReactNode }) {
  const { user, loading, failed, left, retry } = useSession();
  const { pathname, search } = useLocation();
  if (user) return <>{children}</>;
  if (loading) return <div className="full-page">Loading…</div>;
  if (failed)
    return (
      <div className="full-page" role="alert">
        <p>{failed}</p>
        <button className="btn" onClick={retry}>
          Try again
        </button>
      </div>
    );
  return <Navigate to="/login" replace state={left ? null : { from: pathname + search }} />;
}

/* A page that needs one of these permissions; anyone else is told so (the address may have been shared with them). */
export function Need({ any, children }: { any: Permission[]; children: ReactNode }) {
  const can = useCan();
  return can(...any) ? <>{children}</> : <NoAccess />;
}
function NoAccess() {
  useTitle('No access');
  return (
    <div className="empty">
      <h2>You do not have access to this page</h2>
      <p>Your role does not include it. Ask the Super Admin if you need it for your work.</p>
    </div>
  );
}
