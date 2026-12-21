import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { usePreferences } from '../hooks/usePreferences.js';

export default function SettingsPage() {
  const { theme, setTheme, sidebarSide, setSidebarSide } = usePreferences();

  return (
    <>
      <PageHeader
        title="Settings"
        description="Customize appearance theme and sidebar navigation placement."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Theme"
          description="Choose between Light and Dark mode across Pill Safe."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                theme === 'light'
                  ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  theme === 'light'
                    ? 'bg-brand-teal text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon name="sun" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Light Theme
                  </p>
                  {theme === 'light' && (
                    <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Clean bright workspace surfaces.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                theme === 'dark'
                  ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  theme === 'dark'
                    ? 'bg-brand-teal text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon name="moon" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Dark Theme
                  </p>
                  {theme === 'dark' && (
                    <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Low-glare navy workspace surfaces.
                </p>
              </div>
            </button>
          </div>
        </Panel>

        <Panel
          title="Sidebar Position"
          description="Dock the navigation sidebar on the left or right side."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setSidebarSide('left')}
              aria-pressed={sidebarSide === 'left'}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                sidebarSide === 'left'
                  ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  sidebarSide === 'left'
                    ? 'bg-brand-teal text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon name="panelLeft" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Left Sidebar
                  </p>
                  {sidebarSide === 'left' && (
                    <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Standard left-hand navigation dock.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSidebarSide('right')}
              aria-pressed={sidebarSide === 'right'}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                sidebarSide === 'right'
                  ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  sidebarSide === 'right'
                    ? 'bg-brand-teal text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon name="panelRight" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Right Sidebar
                  </p>
                  {sidebarSide === 'right' && (
                    <Icon name="check" className="h-4 w-4 shrink-0 text-brand-teal" />
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Right-hand navigation dock.
                </p>
              </div>
            </button>
          </div>
        </Panel>
      </div>
    </>
  );
}
