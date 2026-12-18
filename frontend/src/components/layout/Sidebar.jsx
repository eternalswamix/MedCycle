import { NavLink } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import Logo from '../ui/Logo.jsx';
import { NAV_ITEMS } from '../../config/navigation.js';
import { useOrganization } from '../../hooks/useOrganization.js';

// The navy navigation panel.
//   isOpen   -> mobile only: is the drawer showing?
//   onClose  -> called when a link, the overlay or the close button is used
//
// Desktop (lg and up): always visible, fixed on the left.
// Mobile: slides in as a drawer over the page, with a dark overlay behind it.
export default function Sidebar({ isOpen, onClose }) {
  const { organization } = useOrganization();

  return (
    <>
      {/* Dark overlay behind the mobile drawer. Clicking it closes the menu. */}
      <div
        className={`fixed inset-0 z-30 bg-brand-navy/50 lg:hidden ${isOpen ? 'block' : 'hidden'}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-brand-navy text-white transition-[transform,visibility] duration-200 lg:visible lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <Logo />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white lg:hidden"
          >
            <Icon name="close" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  isActive
                    ? 'bg-white/10 text-white'
                    : 'text-white/70 hover:bg-white/5 hover:text-white'
                }`
              }
            >
              {/* NavLink tells us whether this link matches the current URL. */}
              {({ isActive }) => (
                <>
                  <span
                    className={`h-5 w-1 shrink-0 rounded-full ${
                      isActive ? 'bg-brand-teal' : 'bg-transparent'
                    }`}
                  />
                  <Icon name={item.icon} />
                  <span className="truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-2 border-t border-white/10 p-4">
          <p className="text-xs text-white/60">Viewing as</p>
          <p className="text-sm font-medium text-white">{organization.name}</p>
          <p className="text-xs leading-relaxed text-white/60">
            Demo build with synthetic data only. Figures are estimates and do not replace
            professional pharmacy judgement.
          </p>
        </div>
      </aside>
    </>
  );
}