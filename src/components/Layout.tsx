import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useCount } from '../hooks';
import { allows, useSession } from '../session';
import type { Permission } from '../types';
import { Icon, type IconName } from './ui';

interface Item {
  to: string;
  label: string;
  icon: IconName;
  any: Permission[];
  end?: boolean;
  /* Other addresses that belong to this entry. */
  also?: string[];
  /* What waits there is counted beside it. */
  counted?: 'lobby';
}
/* The module's navigation (PRD §3.3, §4.4, §8.1): each entry for those whose role includes it. */
const NAV: { title: string; items: Item[] }[] = [
  {
    title: 'Overview',
    items: [
      { to: '/dashboard', label: 'Management Dashboard', icon: 'dashboard', any: ['management_dashboard.view'] },
      { to: '/invoicing', label: 'Invoicing Dashboard', icon: 'invoicing', any: ['invoicing_dashboard.view'], end: true },
      { to: '/reports', label: 'Financial Reports', icon: 'report', any: ['reports.view'] },
    ],
  },
  {
    title: 'Invoicing',
    items: [
      { to: '/invoicing/batches', label: 'Course Invoicing', icon: 'grid', any: ['invoices.view'], also: ['/invoicing/milestones'] },
      { to: '/lobby', label: 'Started Courses', icon: 'inbox', any: ['batches.view'], counted: 'lobby' },
      { to: '/batches', label: 'Batch Management', icon: 'batches', any: ['batches.view'] },
      { to: '/purchase-orders', label: 'Purchase Orders', icon: 'po', any: ['purchase_orders.view'] },
      { to: '/invoices', label: 'Invoices', icon: 'invoice', any: ['invoices.view'] },
      { to: '/payments', label: 'Payments', icon: 'payment', any: ['payments.view_history'] },
    ],
  },
  {
    title: 'Configuration',
    items: [
      { to: '/masters/programs', label: 'Programs and Courses', icon: 'masters', any: ['masters.view'], also: ['/masters'] },
      { to: '/config/financials', label: 'Course Fees and GST', icon: 'rupee', any: ['financial_config.view'] },
      { to: '/config/milestones', label: 'Milestones', icon: 'milestone', any: ['milestone_config.view', 'financial_config.view'] },
      { to: '/config/annexures', label: 'Annexure Types', icon: 'annexure', any: ['annexure_config.view'] },
      { to: '/po-templates', label: 'PO Templates', icon: 'template', any: ['po_templates.view'] },
      { to: '/config/api', label: 'Batch API', icon: 'link', any: ['api_config.view'] },
      { to: '/settings', label: 'Company and Settings', icon: 'settings', any: ['settings.view'] },
    ],
  },
  {
    title: 'Administration',
    items: [
      { to: '/users', label: 'Users', icon: 'users', any: ['users_roles.view'] },
      { to: '/roles', label: 'Roles', icon: 'roles', any: ['users_roles.view'] },
      { to: '/audit', label: 'Audit Log', icon: 'audit', any: ['audit.view'] },
    ],
  },
];
const COLLAPSED = 'sarthi.invoicing.sidebar';
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/* The frame of every signed-in page: the top bar, the sidebar and the page. On small screens the sidebar slides in. */
export function Layout() {
  const { user, signOut } = useSession();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => setOpen(false), [pathname]);
  const unread = useCount(user ? '/notifications/unread' : null, pathname);
  const counts = { lobby: useCount(user && allows(user, 'batches.view') ? '/lobby/count' : null, pathname) };
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  const toggle = () => {
    try {
      localStorage.setItem(COLLAPSED, narrow ? '0' : '1');
    } catch {
      /* not remembered */
    }
    setNarrow(!narrow);
  };
  if (!user) return null;
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => allows(user, ...i.any)) })).filter((g) => g.items.length);
  return (
    <div className={`shell${narrow ? ' narrow' : ''}${open ? ' open' : ''}`}>
      <a className="skip" href="#main">
        Skip to the page
      </a>
      <header className="topbar">
        <button type="button" className="menu-btn" aria-label="Open the menu" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(!open)}>
          <Icon name="menu" size={20} />
        </button>
        <span className="brand-mark" aria-hidden="true">
          <Icon name="invoice" size={22} />
        </span>
        <div className="brand">
          <strong>SARTHI Portal</strong>
          <span>Purchase Orders, Invoicing and Payments</span>
        </div>
        <div className="topbar-user">
          <Link className="bell" to="/notifications" aria-label={unread ? `Notifications, ${unread} not read` : 'Notifications'} title="Notifications">
            <Icon name="bell" size={20} />
            {unread ? <span aria-hidden="true">{unread > 99 ? '99+' : unread}</span> : null}
          </Link>
          <Link className="who" to="/account" title="Your account">
            <span className="avatar" aria-hidden="true">
              {initials(user.name)}
            </span>
            <span className="who-text">
              {user.name}
              <small>{user.role.name}</small>
            </span>
          </Link>
          <button type="button" className="btn light sm" onClick={signOut} aria-label="Sign out">
            <Icon name="logout" size={16} /> <span className="logout-label">Sign out</span>
          </button>
        </div>
      </header>
      <div className="shell-body">
        <aside id="sidebar" className="sidebar">
          <nav aria-label="Sections">
            {groups.map((g) => (
              <div key={g.title} className="nav-group">
                <p>{g.title}</p>
                {g.items.map((i) => (
                  <NavLink
                    key={i.to}
                    to={i.to}
                    end={i.end}
                    title={narrow ? i.label : undefined}
                    className={({ isActive }) => (isActive || i.also?.some((a) => pathname.startsWith(a)) ? 'active' : '')}
                  >
                    <Icon name={i.icon} />
                    <span>{i.label}</span>
                    {i.counted && counts[i.counted] ? (
                      <b className="nav-count">
                        <span className="sr-only">: </span>
                        {counts[i.counted]} <span className="sr-only">waiting</span>
                      </b>
                    ) : null}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <button type="button" className="collapse" onClick={toggle} aria-pressed={narrow} aria-label={narrow ? 'Show the menu names' : 'Show only the menu icons'}>
            <Icon name={narrow ? 'right' : 'left'} size={16} /> <span>Collapse</span>
          </button>
        </aside>
        {open ? <div className="menu-backdrop" aria-hidden="true" onClick={() => setOpen(false)} /> : null}
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
