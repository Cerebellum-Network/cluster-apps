import { useEffect } from 'react';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation, useOutletContext } from 'react-router-dom';
import { Provider as UIProvider } from '@cluster-apps/ui';
import { CircularProgress, GlobalStyles, Stack, ThemeProvider } from '@mui/material';
import { developerConsoleTheme } from '@cluster-apps/developer-console/src/theme';
import { color } from '@cluster-apps/developer-console/src/theme/tokens';

import { Shell } from '~/components/Shell';
import { CustomerPage } from '~/pages/CustomerPage';
import { Customers } from '~/pages/Customers';
import { Delivery } from '~/pages/Delivery';
import { Egress } from '~/pages/Egress';
import { Inference } from '~/pages/Inference';
import { Login } from '~/pages/Login';
import { ModelSettings } from '~/pages/ModelSettings';
import { ProviderAdd } from '~/pages/ProviderAdd';
import { ProviderConnect } from '~/pages/ProviderConnect';
import { ProviderEarnings } from '~/pages/ProviderEarnings';
import { ProviderNode } from '~/pages/ProviderNode';
import { ProviderNodes } from '~/pages/ProviderNodes';
import { ProviderOverview } from '~/pages/ProviderOverview';
import { ProviderVolumes } from '~/pages/ProviderVolumes';
import { Nodes } from '~/pages/Nodes';
import { Overview } from '~/pages/Overview';
import { Plans } from '~/pages/Plans';
import { Revenue } from '~/pages/Revenue';
import { SandboxList } from '~/pages/SandboxList';
import { SandboxesService } from '~/pages/SandboxesService';
import { Sources } from '~/pages/Sources';
import { Storage } from '~/pages/Storage';
import { homeOf, loadRole, PROVIDER_HOME, roleAreas, saveRole, type Area } from '~/session/role';
import { SessionProvider, useSession } from '~/session/SessionProvider';

/** Pages need a backend session; without one, sign in and come back. */
function RequireSession() {
  const s = useSession();
  const location = useLocation();
  if (s.restoring) {
    return (
      <Stack minHeight="100vh" alignItems="center" justifyContent="center">
        <CircularProgress size={28} aria-label="Checking your session" />
      </Stack>
    );
  }
  if (!s.info) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** A page of one role's area: a wallet without that role goes to the area it has. */
function RequireArea({ area }: { area: Area }) {
  const { info } = useSession();
  const shell = useOutletContext();
  const a = roleAreas(info, loadRole());
  const allowed = area === 'manager' ? a.manager : a.provider;
  // A manager opens in the area it used last.
  useEffect(() => {
    if (a.switcher && allowed) saveRole(area);
  }, [a.switcher, allowed, area]);
  if (!allowed) return <Navigate to={homeOf(a.home)} replace />;
  // The shell's context (selected provider, node count) reaches the pages through this Outlet.
  return <Outlet context={shell} />;
}

/** The first page: the area the wallet has, or the one it used last when it has both. */
function Landing() {
  const { info } = useSession();
  const { home } = roleAreas(info, loadRole());
  return home === 'provider' ? <Navigate to={PROVIDER_HOME} replace /> : <Overview />;
}

/** Keeps an old link working: same filters, new place. */
function Moved({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={to + search} replace />;
}

const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  // Connect a machine (T30): one page outside the shell. An invite link opens it signed out, and
  // the provider signs in on it; without a link it asks for a session itself.
  { path: '/provider/connect', element: <ProviderConnect /> },
  {
    element: <RequireSession />,
    children: [
      {
        element: <Shell />,
        children: [
          { index: true, element: <Landing /> },
          {
            path: 'provider',
            element: <RequireArea area="provider" />,
            children: [
              { index: true, element: <Navigate to="overview" replace /> },
              { path: 'overview', element: <ProviderOverview /> },
              { path: 'nodes', element: <ProviderNodes /> },
              { path: 'nodes/:id', element: <ProviderNode /> },
              { path: 'earnings', element: <ProviderEarnings /> },
              { path: 'add', element: <ProviderAdd /> },
              // The connect page's first address.
              { path: 'join', element: <Moved to="/provider/connect" /> },
              { path: 'volumes', element: <ProviderVolumes /> },
            ],
          },
          {
            element: <RequireArea area="manager" />,
            children: [
              { path: 'nodes', element: <Nodes /> },
              { path: 'customers', element: <Customers /> },
              { path: 'customers/:key', element: <CustomerPage /> },
              { path: 'revenue', element: <Revenue /> },
              { path: 'plans', element: <Plans /> },
              { path: 'storage', element: <Storage /> },
              { path: 'delivery', element: <Delivery /> },
              { path: 'inference', element: <Inference /> },
              { path: 'inference/nodes/:nodeId/models/:bucket/:name/:version', element: <ModelSettings /> },
              {
                // A service: live nodes and usage on top, then its lists.
                path: 'sandboxes',
                element: <SandboxesService />,
                children: [
                  { index: true, element: <SandboxList /> },
                  { path: 'egress', element: <Egress /> },
                  // Placements and usage records are no longer tabs: a sandbox's
                  // drawer says where it runs and why; usage is the charts above.
                  { path: 'placements', element: <Moved to="/sandboxes" /> },
                  { path: 'usage', element: <Moved to="/sandboxes" /> },
                ],
              },
              // Earlier addresses.
              { path: 'placements', element: <Moved to="/sandboxes" /> },
              { path: 'egress', element: <Moved to="/sandboxes/egress" /> },
              { path: 'usage', element: <Moved to="/sandboxes" /> },
              { path: 'sources', element: <Sources /> },
              { path: 'missing/storage', element: <Moved to="/storage" /> },
              { path: 'missing/delivery', element: <Moved to="/delivery" /> },
              { path: 'missing/customers', element: <Moved to="/customers" /> },
              { path: 'missing/:screen', element: <Navigate to="/sources" replace /> },
              { path: '*', element: <Navigate to="/" replace /> },
            ],
          },
        ],
      },
    ],
  },
]);

export default function App() {
  return (
    <UIProvider>
      <ThemeProvider theme={developerConsoleTheme}>
        <GlobalStyles
          styles={{
            body: { background: color.page },
            '@media (prefers-reduced-motion: reduce)': {
              '*': { animation: 'none !important', transition: 'none !important' },
            },
          }}
        />
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </ThemeProvider>
    </UIProvider>
  );
}
