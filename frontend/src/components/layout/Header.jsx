import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import Logo from '../ui/Logo.jsx';
import UserAvatar from '../ui/UserAvatar.jsx';
import OrganizationSwitcher from './OrganizationSwitcher.jsx';
import { ALL_NAV_ITEMS } from '../../config/navigation.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { usePreferences } from '../../hooks/usePreferences.js';
import { prefetchRouteChunk } from '../../routes/prefetch.js';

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
      className="rounded-xl border border-slate-200/80 bg-white p-1.5 text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal"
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
  const { pathname } = useLocation();
  const { profile } = useAuth();
  const { organization, organizations, store, stores, isMultiStore } = useOrganization();
  const { theme } = usePreferences();
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);

  useEffect(() => {
    if (!isUserMenuOpen) return undefined;

    const handlePointerDown = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setIsUserMenuOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsUserMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen]);

  const currentPage = ALL_NAV_ITEMS.find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`)
  );
  const isRight = sidebarSide === 'right';
  const centerTitle = isMultiStore
    ? organization?.name
    : (store?.name || organization?.name);
  const hasSwitcher = organizations.length > 1 || (isMultiStore && stores.length > 1);

  return (
    <header className="sticky top-0 z-20 grid h-14 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-slate-200/75 bg-white/85 px-4 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center justify-start gap-3">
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

        <div className="hidden min-w-0 items-center gap-2 lg:flex">
          <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
            {currentPage ? currentPage.label : 'Pill Safe'}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCommand}
          aria-label="Quick navigation (Ctrl+K)"
          className="hidden items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/90 px-2.5 py-1 text-xs text-slate-500 transition hover:border-slate-300 hover:bg-white hover:text-slate-800 md:inline-flex"
        >
          <Icon name="search" className="h-3.5 w-3.5 text-slate-400" />
          <span>Quick jump</span>
          <kbd className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">
            ⌘K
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

      <div className="flex shrink-0 items-center justify-end gap-2.5 sm:gap-3">
        <OrganizationSwitcher />

        {hasSwitcher && (
          <div className="hidden h-5 w-px bg-slate-200 dark:bg-slate-700 sm:block" aria-hidden="true" />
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
