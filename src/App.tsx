import { Component, lazy, Suspense, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/ui';
import { AccountPage, LoginPage } from './pages/account';
import { useTitle } from './hooks';
import { homeOf, Need, RequireUser, SessionProvider, useSession } from './session';
import type { Permission } from './types';

/* Each area is its own file, loaded when it is first opened. */
const dashboards = () => import('./pages/dashboard');
const lobby = () => import('./pages/lobby');
const notices = () => import('./pages/notifications');
const batches = () => import('./pages/batches');
const grid = () => import('./pages/invoicing');
const invoices = () => import('./pages/invoices');
const payments = () => import('./pages/payments');
const orders = () => import('./pages/purchase-orders');
const templates = () => import('./pages/po-templates');
const reports = () => import('./pages/reports');
const masters = () => import('./pages/masters');
const annexures = () => import('./pages/annexures');
const financials = () => import('./pages/financials');
const milestones = () => import('./pages/milestones');
const api = () => import('./pages/api-config');
const settings = () => import('./pages/settings');
const access = () => import('./pages/access');

const page = <M extends Record<K, () => ReactNode>, K extends string>(load: () => Promise<M>, name: K) => lazy(async () => ({ default: (await load())[name] }));
const Management = page(dashboards, 'ManagementDashboard');
const ManagementBatch = page(dashboards, 'DashboardBatch');
const Invoicing = page(dashboards, 'InvoicingDashboardPage');
const Lobby = page(lobby, 'LobbyPage');
const Notifications = page(notices, 'NotificationsPage');
const BatchList = page(batches, 'BatchList');
const BatchPage = page(batches, 'BatchPage');
const BatchNew = page(batches, 'BatchNew');
const BatchEdit = page(batches, 'BatchEdit');
const Grid = page(grid, 'InvoicingGrid');
const Milestone = page(grid, 'MilestonePage');
const InvoiceList = page(invoices, 'InvoiceList');
const InvoicePage = page(invoices, 'InvoicePage');
const PaymentList = page(payments, 'PaymentList');
const OrderList = page(orders, 'PurchaseOrderList');
const OrderPage = page(orders, 'PurchaseOrderPage');
const TemplateList = page(templates, 'TemplateList');
const TemplateNew = page(templates, 'TemplateNew');
const TemplatePage = page(templates, 'TemplatePage');
const TemplateVersion = page(templates, 'TemplateVersionPage');
const ReportList = page(reports, 'ReportList');
const ReportPage = page(reports, 'ReportPage');
const Programs = page(masters, 'ProgramsPage');
const Courses = page(masters, 'CoursesPage');
const Centres = page(masters, 'CentresPage');
const Annexures = page(annexures, 'AnnexuresPage');
const AnnexureDetail = page(annexures, 'AnnexurePage');
const FinancialList = page(financials, 'FinancialList');
const FinancialNew = page(financials, 'FinancialNew');
const FinancialPage = page(financials, 'FinancialPage');
const MilestoneList = page(milestones, 'MilestoneList');
const MilestoneNew = page(milestones, 'MilestoneNew');
const MilestoneConfigPage = page(milestones, 'MilestoneConfigPage');
const ApiList = page(api, 'ApiList');
const ApiNew = page(api, 'ApiNew');
const ApiPage = page(api, 'ApiPage');
const SettingsPage = page(settings, 'SettingsPage');
const Users = page(access, 'UsersPage');
const Roles = page(access, 'RolesPage');
const Audit = page(access, 'AuditPage');

const ROUTES: [path: string, any: Permission[], element: ReactNode][] = [
  ['dashboard', ['management_dashboard.view'], <Management />],
  ['dashboard/batches/:id', ['management_dashboard.view_batches'], <ManagementBatch />],
  ['invoicing', ['invoicing_dashboard.view'], <Invoicing />],
  ['invoicing/batches', ['invoices.view'], <Grid />],
  ['invoicing/milestones/:id', ['invoices.view'], <Milestone />],
  ['lobby', ['batches.view'], <Lobby />],
  ['batches', ['batches.view'], <BatchList />],
  ['batches/new', ['batches.create'], <BatchNew />],
  ['batches/:id', ['batches.view'], <BatchPage />],
  ['batches/:id/edit', ['batches.edit'], <BatchEdit />],
  ['invoices', ['invoices.view'], <InvoiceList />],
  ['invoices/:id', ['invoices.view'], <InvoicePage />],
  ['payments', ['payments.view_history'], <PaymentList />],
  ['purchase-orders', ['purchase_orders.view'], <OrderList />],
  ['purchase-orders/:id', ['purchase_orders.view'], <OrderPage />],
  ['po-templates', ['po_templates.view'], <TemplateList />],
  ['po-templates/new', ['po_templates.configure'], <TemplateNew />],
  ['po-templates/:id', ['po_templates.view'], <TemplatePage />],
  ['po-template-versions/:id', ['po_templates.view'], <TemplateVersion />],
  ['reports', ['reports.view'], <ReportList />],
  ['reports/:key', ['reports.view'], <ReportPage />],
  ['masters/programs', ['masters.view'], <Programs />],
  ['masters/courses', ['masters.view'], <Courses />],
  ['masters/centres', ['masters.view'], <Centres />],
  ['config/annexures', ['annexure_config.view'], <Annexures />],
  ['config/annexures/:id', ['annexure_config.view'], <AnnexureDetail />],
  ['config/financials', ['financial_config.view'], <FinancialList />],
  ['config/financials/new', ['financial_config.configure'], <FinancialNew />],
  ['config/financials/:id', ['financial_config.view'], <FinancialPage />],
  ['config/milestones', ['milestone_config.view', 'financial_config.view'], <MilestoneList />],
  ['config/milestones/new', ['milestone_config.configure'], <MilestoneNew />],
  ['config/milestones/:id', ['milestone_config.view', 'financial_config.view'], <MilestoneConfigPage />],
  ['config/api', ['api_config.view'], <ApiList />],
  ['config/api/new', ['api_config.configure'], <ApiNew />],
  ['config/api/:id', ['api_config.view'], <ApiPage />],
  ['settings', ['settings.view'], <SettingsPage />],
  ['users', ['users_roles.view'], <Users />],
  ['roles', ['users_roles.view'], <Roles />],
  ['audit', ['audit.view'], <Audit />],
];

export function App() {
  return (
    <SessionProvider>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireUser>
                <Layout />
              </RequireUser>
            }
          >
            <Route index element={<Home />} />
            <Route path="account" element={<AccountPage />} />
            <Route
              path="notifications"
              element={
                <Screen>
                  <Notifications />
                </Screen>
              }
            />
            {ROUTES.map(([path, any, element]) => (
              <Route
                key={path}
                path={path}
                element={
                  <Need any={any}>
                    <Screen>{element}</Screen>
                  </Need>
                }
              />
            ))}
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ToastProvider>
    </SessionProvider>
  );
}

const Home = () => {
  const { user } = useSession();
  return <Navigate to={user ? homeOf(user) : '/login'} replace />;
};
function NotFound() {
  useTitle('Page not found');
  return (
    <div className="empty">
      <h2>This page does not exist</h2>
      <p>
        The address may be old or mistyped. <Link to="/">Go to your first page</Link>
      </p>
    </div>
  );
}

/* A page: shown when its file is here; a failure in one page leaves the menu and the other pages working. */
function Screen({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <Boundary key={pathname}>
      <Suspense
        fallback={
          <div className="loading" role="status">
            <span className="spinner" aria-hidden="true" /> Loading…
          </div>
        }
      >
        {children}
      </Suspense>
    </Boundary>
  );
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty" role="alert">
        <h2>This page could not be shown</h2>
        <p>Something went wrong on the page itself. Nothing you saved is lost.</p>
        <p style={{ marginTop: 14 }}>
          <button type="button" className="btn" onClick={() => window.location.reload()}>
            Load the page again
          </button>
        </p>
      </div>
    );
  }
}
