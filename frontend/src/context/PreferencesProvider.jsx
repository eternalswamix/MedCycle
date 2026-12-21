import { useCallback, useEffect, useMemo, useState } from 'react';
import { PreferencesContext } from './preferencesContext.js';

const THEME_STORAGE_KEY = 'medicycle.theme';
const SIDEBAR_SIDE_KEY = 'medicycle.sidebar.side';

function readThemePref() {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    return val === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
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

function applyThemeToDocument(theme) {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
}

export default function PreferencesProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    const initial = readThemePref();
    applyThemeToDocument(initial);
    return initial;
  });
  const [sidebarSide, setSidebarSideState] = useState(() => readSidePref());

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback((nextTheme) => {
    const normalized = nextTheme === 'dark' ? 'dark' : 'light';
    setThemeState(normalized);
    applyThemeToDocument(normalized);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      applyThemeToDocument(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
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

  const value = useMemo(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      sidebarSide,
      setSidebarSide,
      toggleSidebarSide,
    }),
    [theme, setTheme, toggleTheme, sidebarSide, setSidebarSide, toggleSidebarSide]
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}
