import { useCallback, useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import Header from './Header.jsx';
import CommandPalette from './CommandPalette.jsx';
import { useAuth } from '../../hooks/useAuth.js';

const SIDEBAR_OPEN_KEY = 'medicycle.sidebar.open';
const SIDEBAR_SIDE_KEY = 'medicycle.sidebar.side';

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

function readSidePref() {
  try {
    const val = window.localStorage.getItem(SIDEBAR_SIDE_KEY);
    return val === 'right' ? 'right' : 'left';
  } catch {
    return 'left';
  }
}

export default function Layout() {
  const { authError } = useAuth();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isDesktopOpen, setIsDesktopOpen] = useState(() => readBoolPref(SIDEBAR_OPEN_KEY, true));
  const [sidebarSide, setSidebarSideState] = useState(() => readSidePref());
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

  const closeSidebar = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setIsDesktopOpen(false);
      try {
        window.localStorage.setItem(SIDEBAR_OPEN_KEY, 'false');
      } catch {
        // Ignore storage errors
      }
    } else {
      setIsMobileOpen(false);
    }
  }, []);

  const setSidebarSide = useCallback((nextSide) => {
    const normalized = nextSide === 'right' ? 'right' : 'left';
    setSidebarSideState(normalized);
    try {
      window.localStorage.setItem(SIDEBAR_SIDE_KEY, normalized);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleSidebarSide = useCallback(() => {
    setSidebarSideState((prev) => {
      const next = prev === 'right' ? 'left' : 'right';
      try {
        window.localStorage.setItem(SIDEBAR_SIDE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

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
    <div className="min-h-screen bg-slate-50 text-slate-800">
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
        onClose={closeSidebar}
        onChangeSide={setSidebarSide}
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
          className="mc-page-enter mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8"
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
