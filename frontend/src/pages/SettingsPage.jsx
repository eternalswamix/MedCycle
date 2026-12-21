import { lazy, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { PageSkeleton } from '../components/ui/Skeleton.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { usePreferences } from '../hooks/usePreferences.js';
import { apiRequest } from '../services/api.js';

const StoreManagementPage = lazy(() => import('./StoreManagementPage.jsx'));
const TeamManagementPage = lazy(() => import('./TeamManagementPage.jsx'));
const OrganizationSettingsPage = lazy(() => import('./OrganizationSettingsPage.jsx'));

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { theme, setTheme, sidebarSide, setSidebarSide } = usePreferences();
  const { organization, store, stores, isMultiStore, can, refreshWorkspace } = useOrganization();

  const [upgrading, setUpgrading] = useState(false);
  const [upgradeBanner, setUpgradeBanner] = useState('');
  const [upgradeError, setUpgradeError] = useState('');

  const tabs = useMemo(() => {
    const items = [
      { id: 'general', label: 'General', icon: 'settings' },
    ];
    if (can('store.view')) {
      items.push({
        id: 'stores',
        label: isMultiStore ? 'Stores & Branches' : 'Store Details',
        icon: 'store',
      });
    }
    if (can('team.view')) {
      items.push({ id: 'team', label: 'Team & Roles', icon: 'users' });
    }
    if (isMultiStore && can('org.view')) {
      items.push({ id: 'organization', label: 'Organization', icon: 'building' });
    }
    return items;
  }, [can, isMultiStore]);

  const requestedTab = searchParams.get('tab') || 'general';
  const activeTab = tabs.some((tab) => tab.id === requestedTab) ? requestedTab : 'general';
  const canUpgradeMode = !isMultiStore && Boolean(organization?.id) && (can('org.manage') || can('store.manage'));

  function selectTab(tabId) {
    if (tabId === 'general') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: tabId }, { replace: true });
    }
  }

  async function handleUpgradeToMultiStore() {
    if (!organization?.id || upgrading) return;
    setUpgradeError('');
    setUpgradeBanner('');
    setUpgrading(true);
    try {
      await apiRequest(`/organizations/${organization.id}`, {
        method: 'PUT',
        body: JSON.stringify({ registration_mode: 'multi_store' }),
      });
      await refreshWorkspace();
      setUpgradeBanner('Upgraded to Multi-Store Organization. Organization settings and branch management are now unlocked.');
    } catch (err) {
      setUpgradeError(err.message);
    } finally {
      setUpgrading(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description={
          isMultiStore
            ? 'Manage appearance, branches, team access, and organization details.'
            : 'Manage appearance, store profile, team access, and workspace mode.'
        }
      />

      {tabs.length > 1 && (
        <div
          role="tablist"
          aria-label="Settings sections"
          className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => selectTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  isActive
                    ? 'bg-brand-navy text-white shadow-xs dark:bg-brand-teal dark:text-slate-950'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Icon name={tab.icon} className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {activeTab === 'general' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel
            title="Theme"
            description="Choose between Light and Dark mode across Pill Safe."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={theme === 'light'}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                  theme === 'light'
                    ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    theme === 'light'
                      ? 'bg-brand-teal text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon name="sun" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Light Theme
                    </p>
                    {theme === 'light' && (
                      <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Clean bright workspace surfaces.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={theme === 'dark'}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                  theme === 'dark'
                    ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    theme === 'dark'
                      ? 'bg-brand-teal text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon name="moon" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Dark Theme
                    </p>
                    {theme === 'dark' && (
                      <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Low-glare navy workspace surfaces.
                  </p>
                </div>
              </button>
            </div>
          </Panel>

          <Panel
            title="Sidebar Position"
            description="Dock the navigation sidebar on the left or right side."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSidebarSide('left')}
                aria-pressed={sidebarSide === 'left'}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                  sidebarSide === 'left'
                    ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    sidebarSide === 'left'
                      ? 'bg-brand-teal text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon name="panelLeft" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Left Sidebar
                    </p>
                    {sidebarSide === 'left' && (
                      <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Standard left-hand navigation dock.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSidebarSide('right')}
                aria-pressed={sidebarSide === 'right'}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                  sidebarSide === 'right'
                    ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    sidebarSide === 'right'
                      ? 'bg-brand-teal text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon name="panelRight" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Right Sidebar
                    </p>
                    {sidebarSide === 'right' && (
                      <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Right-hand navigation dock.
                  </p>
                </div>
              </button>
            </div>
          </Panel>

          <Panel
            title="Workspace Mode"
            description={
              isMultiStore
                ? 'Your workspace supports multiple branches under a shared organization.'
                : 'Upgrade from a single pharmacy store to manage multiple branches and organization-wide settings.'
            }
            className="lg:col-span-2"
          >
            {upgradeBanner && (
              <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                {upgradeBanner}
              </div>
            )}
            {upgradeError && (
              <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {upgradeError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      isMultiStore
                        ? 'bg-teal-50 text-brand-teal dark:bg-teal-950/60'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {isMultiStore ? 'Multi-Store Organization' : 'Single Pharmacy Store'}
                  </span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {isMultiStore ? organization?.name : (store?.name || organization?.name)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isMultiStore
                    ? `Active across ${stores.length} store${stores.length === 1 ? '' : 's'}. Manage firm profile in Organization or branches in Stores & Branches.`
                    : 'Running streamlined Single Store mode. Multi-store branch switching and Organization management stay hidden until you upgrade.'}
                </p>
              </div>

              {canUpgradeMode && (
                <button
                  type="button"
                  onClick={handleUpgradeToMultiStore}
                  disabled={upgrading}
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-teal px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-50"
                >
                  <Icon name="building" className="h-4 w-4" />
                  <span>{upgrading ? 'Upgrading...' : 'Upgrade to Multi-Store'}</span>
                </button>
              )}

              {isMultiStore && (
                <div className="flex flex-wrap gap-2">
                  {can('store.view') && (
                    <button
                      type="button"
                      onClick={() => selectTab('stores')}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Manage Branches
                    </button>
                  )}
                  {can('org.view') && (
                    <button
                      type="button"
                      onClick={() => selectTab('organization')}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Organization Profile
                    </button>
                  )}
                </div>
              )}
            </div>
          </Panel>
        </div>
      )}

      {activeTab === 'stores' && can('store.view') && (
        <Suspense fallback={<PageSkeleton />}>
          <StoreManagementPage embedded />
        </Suspense>
      )}

      {activeTab === 'team' && can('team.view') && (
        <Suspense fallback={<PageSkeleton />}>
          <TeamManagementPage embedded />
        </Suspense>
      )}

      {activeTab === 'organization' && isMultiStore && can('org.view') && (
        <Suspense fallback={<PageSkeleton />}>
          <OrganizationSettingsPage embedded />
        </Suspense>
      )}
    </>
  );
}
