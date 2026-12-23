import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import Logo from '../ui/Logo.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import UserAvatar from '../ui/UserAvatar.jsx';
import OrganizationSwitcher from './OrganizationSwitcher.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { usePreferences } from '../../hooks/usePreferences.js';
import { prefetchRouteChunk } from '../../routes/prefetch.js';
import { apiRequest, getCachedGet } from '../../services/api.js';

function SidebarToggleButton({ sidebarSide, isDesktopOpen, isMobileOpen, onToggleSidebar }) {
  const sidebarIcon = sidebarSide === 'right' ? 'panelRight' : 'panelLeft';
  const isOpen = isDesktopOpen || isMobileOpen;

  return (
    <button
      type="button"
      onClick={onToggleSidebar}
      aria-label={isOpen ? 'Close sidebar' : 'Open sidebar'}
      title={isOpen ? 'Close sidebar' : 'Open sidebar'}
      aria-controls="app-sidebar"
      aria-expanded={isOpen}
      className="rounded-xl border border-slate-200/80 bg-white p-1.5 text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700"
    >
      <Icon name={sidebarIcon} className="h-4 w-4" />
    </button>
  );
}

export default function Header({
  isMobileOpen,
  isDesktopOpen,
  sidebarSide = 'left',
  onToggleSidebar,
  onOpenCommand,
}) {
  useLocation();
  const { profile, signOut } = useAuth();
  const { organization, organizations, store, stores, isMultiStore, can } = useOrganization();
  const { theme } = usePreferences();
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [fetchedSummary, setFetchedSummary] = useState(null);
  const userMenuRef = useRef(null);
  const notifRef = useRef(null);

  const canViewRisk = can('risk.view');
  const cachedSummary =
    organization?.id && canViewRisk
      ? getCachedGet('/dashboard/summary', organization.id, store?.id)?.data ?? null
      : null;

  useEffect(() => {
    if (!organization?.id || !canViewRisk || cachedSummary) return undefined;
    const controller = new AbortController();
    apiRequest('/dashboard/summary', {
      organizationId: organization.id,
      storeId: store?.id,
      signal: controller.signal,
    })
      .then((res) => {
        if (res?.data) setFetchedSummary(res.data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [organization?.id, store?.id, canViewRisk, cachedSummary]);

  const dashSummary = cachedSummary || fetchedSummary;

  useEffect(() => {
    if (!isUserMenuOpen && !isNotifOpen) return undefined;

    const handlePointerDown = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setIsUserMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setIsNotifOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsUserMenuOpen(false);
        setIsNotifOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen, isNotifOpen]);

  const isRight = sidebarSide === 'right';
  const centerTitle = isMultiStore
    ? organization?.name
    : (store?.name || organization?.name);
  const hasSwitcher = organizations.length > 1 || (isMultiStore && stores.length > 1);

  const counts = dashSummary?.risk_summary?.counts ?? {};
  const urgentCount = (counts.EXPIRED ?? 0) + (counts.QUARANTINE ?? 0) + (counts.HIGH ?? 0);
  const topAlerts = dashSummary?.top_alerts ?? [];

  return (
    <header className="sticky top-0 z-20 grid h-16 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-slate-200/75 bg-white/85 px-4 backdrop-blur-md dark:border-slate-800/90 dark:bg-[#081020]/85 dark:shadow-[0_1px_0_rgba(255,255,255,0.04)] sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center justify-start gap-2.5 sm:gap-3">
        {!isRight && (
          <SidebarToggleButton
            sidebarSide={sidebarSide}
            isDesktopOpen={isDesktopOpen}
            isMobileOpen={isMobileOpen}
            onToggleSidebar={onToggleSidebar}
          />
        )}

        <div className="shrink-0 lg:hidden">
          <Logo theme={theme === 'dark' ? 'dark' : 'light'} showTagline={false} />
        </div>

        <button
          type="button"
          onClick={onOpenCommand}
          aria-label="Search medicines, batches, or pages (Ctrl+K)"
          className="hidden min-w-[14rem] max-w-xs items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 py-1.5 text-xs text-slate-500 transition hover:border-slate-300 hover:bg-white hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 md:inline-flex"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Icon name="search" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">Search medicines, batches...</span>
          </span>
          <kbd className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200 dark:bg-slate-700 dark:text-slate-300 dark:ring-slate-600">
            Ctrl + K
          </kbd>
        </button>
      </div>

      <div className="flex min-w-0 items-center justify-center">
        {centerTitle && (
          <p
            title={centerTitle}
            className="max-w-[9.5rem] truncate text-center text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:max-w-[18rem] sm:text-[15px] md:max-w-[24rem]"
          >
            {centerTitle}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 sm:gap-2.5">
        <OrganizationSwitcher />

        {hasSwitcher && (
          <div className="hidden h-5 w-px bg-slate-200 dark:bg-slate-700 sm:block" aria-hidden="true" />
        )}

        {canViewRisk && (
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setIsNotifOpen((prev) => !prev)}
              aria-label="Urgent risk notifications"
              aria-expanded={isNotifOpen}
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Icon name="bell" className="h-4 w-4" />
              {urgentCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold tabular-nums text-white ring-2 ring-white dark:ring-slate-900">
                  {urgentCount > 99 ? '99+' : urgentCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <div
                role="dialog"
                aria-label="Priority alerts"
                className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Priority Alerts ({urgentCount})
                  </span>
                  <Link
                    to="/risk-alerts"
                    onClick={() => setIsNotifOpen(false)}
                    className="text-[11px] font-semibold text-brand-teal hover:underline"
                  >
                    View all →
                  </Link>
                </div>
                {topAlerts.length === 0 ? (
                  <p className="px-4 py-5 text-center text-xs text-slate-500">
                    No urgent risk alerts right now.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {topAlerts.slice(0, 4).map((alert) => (
                      <li key={alert.id}>
                        <Link
                          to={`/risk-alerts?risk_level=${encodeURIComponent(alert.risk_level)}`}
                          onClick={() => setIsNotifOpen(false)}
                          className="flex items-center justify-between gap-2 px-4 py-2.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {alert.medicine_name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              Batch {alert.batch_number} · {alert.days_to_expiry}d
                            </p>
                          </div>
                          <StatusBadge level={alert.risk_level} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        <div className="relative" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => setIsUserMenuOpen((prev) => !prev)}
            aria-label="Account menu"
            title={profile?.full_name || 'Account menu'}
            aria-expanded={isUserMenuOpen}
            aria-haspopup="menu"
            className={`flex items-center justify-center rounded-full p-0.5 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal ${
              isUserMenuOpen
                ? 'ring-2 ring-brand-teal'
                : 'ring-1 ring-slate-200 hover:ring-brand-teal dark:ring-slate-700'
            }`}
          >
            <UserAvatar user={profile} size={32} />
          </button>

          {isUserMenuOpen && (
            <div
              role="menu"
              aria-label="User menu"
              className="absolute right-0 z-50 mt-2 w-52 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="cursor-default select-none border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {profile?.full_name || 'Account'}
                </p>
              </div>

              <div className="py-1">
                <Link
                  to="/profile"
                  role="menuitem"
                  onClick={() => setIsUserMenuOpen(false)}
                  onMouseEnter={() => prefetchRouteChunk('/profile')}
                  onFocus={() => prefetchRouteChunk('/profile')}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Icon name="user" className="h-4 w-4 text-slate-400" />
                  <span>Profile</span>
                </Link>

                <Link
                  to="/settings"
                  role="menuitem"
                  onClick={() => setIsUserMenuOpen(false)}
                  onMouseEnter={() => prefetchRouteChunk('/settings')}
                  onFocus={() => prefetchRouteChunk('/settings')}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Icon name="settings" className="h-4 w-4 text-slate-400" />
                  <span>Settings</span>
                </Link>

                <div className="my-1 border-t border-slate-100 dark:border-slate-800" role="separator" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    signOut();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                >
                  <Icon name="logout" className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {isRight && (
          <SidebarToggleButton
            sidebarSide={sidebarSide}
            isDesktopOpen={isDesktopOpen}
            isMobileOpen={isMobileOpen}
            onToggleSidebar={onToggleSidebar}
          />
        )}
      </div>
    </header>
  );
}
