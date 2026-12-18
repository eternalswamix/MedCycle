// One list that drives the sidebar links AND the page title in the header.
//   to    -> the URL path (must match the <Route path> in App.jsx)
//   label -> the text shown to the user
//   icon  -> a name that the <Icon /> component knows how to draw
export const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/inventory', label: 'Inventory', icon: 'inventory' },
  { to: '/batches', label: 'Batches & Risk Alerts', icon: 'batches' },
  { to: '/forecast', label: 'Demand Forecasting', icon: 'forecast' },
];