import { Link, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import Logo from '../ui/Logo.jsx';
import OrganizationSwitcher from './OrganizationSwitcher.jsx';
import { ALL_NAV_ITEMS } from '../../config/navigation.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useOrganization } from '../../hooks/useOrganization.js';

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
  const { role } = useOrganization();

  const currentPage = ALL_NAV_ITEMS.find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`)
  );
  const isRight = sidebarSide === 'right';

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200/75 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        {!isRight && (
          <SidebarToggleButton
            sidebarSide={sidebarSide}
            isDesktopOpen={isDesktopOpen}
            isMobileOpen={isMobileOpen}
            onToggleSidebar={onToggleSidebar}
          />
        )}

        <div className="shrink-0 lg:hidden">
          <Logo theme="light" showTagline={false} />
        </div>

        <div className="hidden min-w-0 items-center gap-2 sm:flex">
          <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
            {currentPage ? currentPage.label : 'MediCycle AI'}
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

      <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
        <OrganizationSwitcher />

        <div className="hidden h-5 w-px bg-slate-200 sm:block" aria-hidden="true" />

        <Link
          to="/profile"
          className="flex items-center gap-2 rounded-xl px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100/90"
          title="Account profile"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-brand-navy to-brand-teal text-[11px] font-semibold text-white shadow-2xs">
            {(profile?.full_name || profile?.email || 'U').charAt(0).toUpperCase()}
          </span>
          <span className="hidden max-w-[8rem] truncate font-medium text-slate-800 sm:inline">
            {profile?.full_name || 'Account'}
          </span>
          {role && (
            <span className="hidden rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-800 ring-1 ring-inset ring-teal-200/80 md:inline">
              {role.replaceAll('_', ' ')}
            </span>
          )}
        </Link>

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
