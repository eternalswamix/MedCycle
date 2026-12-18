import { useCallback, useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import Header from './Header.jsx';

// The frame around every page: sidebar on the left, header on top, and the
// current page drawn where <Outlet /> sits. The routes in App.jsx decide
// which page that is.
export default function Layout() {
  // Only matters on mobile: is the sidebar drawer open?
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const openSidebar = useCallback(() => setIsSidebarOpen(true), []);
  const closeSidebar = useCallback(() => setIsSidebarOpen(false), []);

  // While the mobile menu is open: Escape closes it, and the page behind
  // it can't scroll. Both are undone automatically when it closes.
  useEffect(() => {
    if (!isSidebarOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isSidebarOpen]);

  return (
    <div className="min-h-screen bg-brand-light text-brand-grey">
      {/* Lets keyboard users jump past the navigation. Hidden until focused. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-brand-navy"
      >
        Skip to main content
      </a>

      <Sidebar isOpen={isSidebarOpen} onClose={closeSidebar} />

      {/* On desktop, leave room for the 16rem (w-64) fixed sidebar. */}
      <div className="lg:pl-64">
        <Header isMenuOpen={isSidebarOpen} onMenuClick={openSidebar} />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}