import { NavLink, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import Logo from '../ui/Logo.jsx';
import { ADMIN_NAV_ITEMS, CORE_NAV_ITEMS } from '../../config/navigation.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { prefetchRouteChunk } from '../../routes/prefetch.js';
import { getCachedGet } from '../../services/api.js';

function NavSection({ title, items, side, onCloseMobile, riskBadgeCount = 0 }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      {title && (
        <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400/80">
          {title}
        </p>
      )}
      {items.map((item) => {
        const showRiskBadge = item.to === '/risk-alerts' && riskBadgeCount > 0;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onCloseMobile}
            onMouseEnter={() => prefetchRouteChunk(item.to)}
            onFocus={() => prefetchRouteChunk(item.to)}
            className={({ isActive }) =>
              `group relative flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                isActive
                  ? 'bg-gradient-to-r from-teal-500/25 via-cyan-500/15 to-transparent text-white ring-1 ring-inset ring-teal-400/30 shadow-xs'
                  : 'text-slate-300 hover:bg-white/6 hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-2 bottom-2 w-0.5 bg-cyan-400 ${
                      side === 'right' ? 'right-0 rounded-l' : 'left-0 rounded-r'
                    }`}
                  />
                )}
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    name={item.icon}
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isActive ? 'text-cyan-300' : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {showRiskBadge && (
                  <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white shadow-xs">
                    {riskBadgeCount > 99 ? '99+' : riskBadgeCount}
                  </span>
                )}
              </>
            )}
          </NavLink>
        );
      })}
    </div>
  );
}

export default function Sidebar({
  isMobileOpen,
  isDesktopOpen,
  side = 'left',
  onCloseMobile,
}) {
  useLocation();
  const { organization, store, isMultiStore, can } = useOrganization();

  const cachedDash = organization?.id
    ? getCachedGet('/dashboard/summary', organization.id, store?.id)?.data
    : null;
  const counts = cachedDash?.risk_summary?.counts ?? {};
  const urgentAlertCount =
    (counts.EXPIRED ?? 0) + (counts.QUARANTINE ?? 0);

  const visibleCore = CORE_NAV_ITEMS.filter(
    (item) => !item.permission || can(item.permission)
  );
  const visibleAdmin = ADMIN_NAV_ITEMS.filter(
    (item) => !item.permission || can(item.permission)
  );

  const isRight = side === 'right';
  const positionClasses = isRight
    ? 'right-0 border-l border-white/10'
    : 'left-0 border-r border-white/10';
  const mobileTranslate = isMobileOpen
    ? 'visible translate-x-0'
    : isRight
      ? 'invisible translate-x-full'
      : 'invisible -translate-x-full';
  const desktopTranslate = isDesktopOpen
    ? 'lg:visible lg:translate-x-0'
    : isRight
      ? 'lg:invisible lg:translate-x-full'
      : 'lg:invisible lg:-translate-x-full';

  return (
    <>
      <div
        className={`fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-xs lg:hidden ${isMobileOpen ? 'block' : 'hidden'}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />

      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={`fixed inset-y-0 z-40 flex w-60 flex-col bg-gradient-to-b from-[#07162a] via-[#0b1f3a] to-[#0e2747] text-white transition-[transform,visibility] duration-200 ${positionClasses} ${mobileTranslate} ${desktopTranslate}`}
      >
        <div className="flex h-16 items-center border-b border-white/10 px-4">
          <Logo showTagline />
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4" aria-label="Primary">
          <NavSection
            items={visibleCore}
            side={side}
            onCloseMobile={onCloseMobile}
            riskBadgeCount={urgentAlertCount}
          />
          <NavSection title="Workspace" items={visibleAdmin} side={side} onCloseMobile={onCloseMobile} />
        </nav>

        <div className="space-y-2.5 border-t border-white/10 bg-[#071426]/90 p-3">
          <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-400/20 bg-emerald-500/10 px-3 py-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300">
              <Icon name="check" className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">System Healthy</p>
              <p className="truncate text-[10px] text-slate-300/80">All systems operational</p>
            </div>
          </div>

          {(organization || store) && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.75)]"
                />
                <p className="truncate text-xs font-semibold text-white">
                  {isMultiStore ? organization?.name : (store?.name || organization?.name)}
                </p>
              </div>
              {isMultiStore && store && (
                <p className="mt-0.5 truncate pl-4 text-[11px] text-slate-400">
                  {store.name}
                </p>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
