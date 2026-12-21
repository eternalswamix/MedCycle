const ROUTE_IMPORTERS = {
  '/dashboard': () => import('../pages/DashboardPage.jsx'),
  '/inventory': () => import('../pages/InventoryPage.jsx'),
  '/batches': () => import('../pages/BatchesPage.jsx'),
  '/risk-alerts': () => import('../pages/RiskAlertsPage.jsx'),
  '/forecast': () => import('../pages/ForecastPage.jsx'),
  '/settings/organization': () => import('../pages/OrganizationSettingsPage.jsx'),
  '/settings/stores': () => import('../pages/StoreManagementPage.jsx'),
  '/settings/team': () => import('../pages/TeamManagementPage.jsx'),
  '/profile': () => import('../pages/ProfilePage.jsx'),
  '/settings': () => import('../pages/SettingsPage.jsx'),
};

const prefetchedPaths = new Set();

export function prefetchRouteChunk(path) {
  const importer = ROUTE_IMPORTERS[path];
  if (!importer || prefetchedPaths.has(path)) return;
  prefetchedPaths.add(path);
  importer().catch(() => {
    prefetchedPaths.delete(path);
  });
}

export { ROUTE_IMPORTERS };
