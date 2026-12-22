export const CORE_NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard', permission: null },
  { to: '/inventory', label: 'Inventory', icon: 'inventory', permission: 'inventory.view' },
  { to: '/batches', label: 'Batches', icon: 'batches', permission: 'batch.view' },
  { to: '/risk-alerts', label: 'Risk Alerts', icon: 'warning', permission: 'risk.view' },
  { to: '/forecast', label: 'Forecasts', icon: 'forecast', permission: 'forecast.view' },
  { to: '/reports', label: 'Reports', icon: 'reports', permission: 'inventory.view' },
  { to: '/settings', label: 'Settings', icon: 'settings', permission: null },
];

export const ADMIN_NAV_ITEMS = [];

export const PROFILE_NAV_ITEM = { to: '/profile', label: 'Profile', icon: 'user', permission: null };
export const SETTINGS_NAV_ITEM = { to: '/settings', label: 'Settings', icon: 'settings', permission: null };

export const ALL_NAV_ITEMS = [
  ...CORE_NAV_ITEMS,
  PROFILE_NAV_ITEM,
];
