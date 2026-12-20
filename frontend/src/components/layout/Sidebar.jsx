import { NavLink } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import Logo from '../ui/Logo.jsx';
import { ADMIN_NAV_ITEMS, CORE_NAV_ITEMS } from '../../config/navigation.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { prefetchRouteChunk } from '../../routes/prefetch.js';

function NavSection({ title, items, onClose }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400/90">
        {title}
      </p>
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={onClose}
          onMouseEnter={() => prefetchRouteChunk(item.to)}
          onFocus={() => prefetchRouteChunk(item.to)}
          className={({ isActive }) =>
            `group relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
              isActive
                ? 'bg-teal-500/15 text-white ring-1 ring-inset ring-teal-400/25 shadow-xs'
                : 'text-slate-300 hover:bg-white/6 hover:text-white'
            }`
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-teal-400"
                />
              )}
              <Icon
                name={item.icon}
                className={`h-4 w-4 shrink-0 transition-colors ${
                  isActive ? 'text-teal-300' : 'text-slate-400 group-hover:text-slate-200'
                }`}
              />
              <span className="truncate">{item.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </div>
  );
}

export default function Sidebar({ isOpen, onClose }) {
  const { organization, store, can } = useOrganization();

  const visibleCore = CORE_NAV_ITEMS.filter(
    (item) => !item.permission || can(item.permission)
  );
  const visibleAdmin = ADMIN_NAV_ITEMS.filter(
    (item) => !item.permission || can(item.permission)
  );

  return (
    <>
      <div
        className={`fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-xs lg:hidden ${isOpen ? 'block' : 'hidden'}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-white/10 bg-gradient-to-b from-brand-navy via-brand-navy to-[#08172b] text-white transition-[transform,visibility] duration-200 lg:visible lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
          <Logo />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 lg:hidden"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Primary">
          <NavSection title="Operations" items={visibleCore} onClose={onClose} />
          <NavSection title="Workspace" items={visibleAdmin} onClose={onClose} />
        </nav>

        {organization && (
          <div className="border-t border-white/10 bg-black/15 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
              />
              <p className="truncate text-xs font-semibold text-white">
                {organization.name}
              </p>
            </div>
            {store && (
              <p className="mt-1 truncate pl-4 text-[11px] text-slate-400">
                {store.name}
              </p>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
