import { useCallback, useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import Header from './Header.jsx';
import CommandPalette from './CommandPalette.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { usePreferences } from '../../hooks/usePreferences.js';

const SIDEBAR_OPEN_KEY = 'medicycle.sidebar.open';

function readBoolPref(key, fallback) {
  try {
    const val = window.localStorage.getItem(key);
    if (val === 'true') return true;
    if (val === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

export default function Layout() {
  const { authError } = useAuth();
  const { sidebarSide, toggleSidebarSide } = usePreferences();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isDesktopOpen, setIsDesktopOpen] = useState(() => readBoolPref(SIDEBAR_OPEN_KEY, true));
  const [isCommandOpen, setIsCommandOpen] = useState(false);

  const toggleSidebar = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setIsDesktopOpen((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(SIDEBAR_OPEN_KEY, String(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    } else {
      setIsMobileOpen((prev) => !prev);
    }
  }, []);

  const closeMobileSidebar = useCallback(() => setIsMobileOpen(false), []);

  const openCommand = useCallback(() => setIsCommandOpen(true), []);
  const closeCommand = useCallback(() => setIsCommandOpen(false), []);

  useEffect(() => {
    const handleGlobalShortcut = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalShortcut);
    return () => window.removeEventListener('keydown', handleGlobalShortcut);
  }, []);

  useEffect(() => {
    if (!isMobileOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsMobileOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isMobileOpen]);

  const contentOffsetClass = !isDesktopOpen
    ? 'lg:pl-0 lg:pr-0'
    : sidebarSide === 'right'
      ? 'lg:pr-60'
      : 'lg:pl-60';

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,_rgba(191,219,254,0.45),_transparent_55%),radial-gradient(ellipse_at_top_left,_rgba(204,251,241,0.35),_transparent_45%),linear-gradient(to_bottom,_#f3f7fd,_#f8fafc)] text-slate-800 dark:bg-[#050a14] dark:bg-[radial-gradient(ellipse_at_top_right,_rgba(37,99,235,0.16),_transparent_55%),radial-gradient(ellipse_at_top_left,_rgba(20,184,166,0.11),_transparent_45%)] dark:text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-brand-navy focus:shadow-md"
      >
        Skip to main content
      </a>

      <Sidebar
        isMobileOpen={isMobileOpen}
        isDesktopOpen={isDesktopOpen}
        side={sidebarSide}
        onCloseMobile={closeMobileSidebar}
      />

      <div className={`transition-[padding] duration-200 ${contentOffsetClass}`}>
        <Header
          isMobileOpen={isMobileOpen}
          isDesktopOpen={isDesktopOpen}
          sidebarSide={sidebarSide}
          onToggleSidebar={toggleSidebar}
          onOpenCommand={openCommand}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="mc-page-enter mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8"
        >
          {authError && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              {authError}
            </div>
          )}
          <Outlet />
        </main>
      </div>

      <CommandPalette
        isOpen={isCommandOpen}
        onClose={closeCommand}
        sidebarSide={sidebarSide}
        onToggleSidebar={toggleSidebar}
        onToggleSidebarSide={toggleSidebarSide}
      />
    </div>
  );
}
