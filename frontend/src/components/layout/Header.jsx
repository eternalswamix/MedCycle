import { useLocation } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import Logo from '../ui/Logo.jsx';
import OrganizationSwitcher from './OrganizationSwitcher.jsx';
import { NAV_ITEMS } from '../../config/navigation.js';
import { useOrganization } from '../../hooks/useOrganization.js';

// The bar across the top of every page.
//   isMenuOpen   -> whether the mobile sidebar is open (used for accessibility)
//   onMenuClick  -> called when the hamburger button is pressed
//
// Left:  hamburger + logo (mobile only; on desktop the logo is in the sidebar)
//        and the current page name.
// Right: organization type tag + organization switcher.
export default function Header({ isMenuOpen, onMenuClick }) {
  const { pathname } = useLocation();
  const { organization } = useOrganization();

  // Which sidebar item matches the current URL? Used for the page title.
  const currentPage = NAV_ITEMS.find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
  );

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-brand-navy/10 bg-white px-4 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          aria-expanded={isMenuOpen}
          aria-controls="app-sidebar"
          className="rounded-lg p-2 text-brand-navy hover:bg-brand-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal lg:hidden"
        >
          <Icon name="menu" className="h-6 w-6" />
        </button>

        {/* Logo: shown here on mobile, where the sidebar is hidden. */}
        <div className="shrink-0 lg:hidden">
          <Logo theme="light" showTagline={false} />
        </div>

        {/* Page context: small label above the current page name. */}
        <div className="hidden min-w-0 border-brand-navy/10 sm:block lg:border-l-0 lg:pl-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-brand-grey/70">
            Current page
          </p>
          <p className="truncate text-base font-semibold text-brand-navy">
            {currentPage ? currentPage.label : 'MediCycle AI'}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <span className="hidden rounded-full bg-brand-light px-3 py-1 text-xs font-medium text-brand-navy md:inline">
          {organization.typeLabel} · Synthetic demo data
        </span>
        <OrganizationSwitcher />
      </div>
    </header>
  );
}