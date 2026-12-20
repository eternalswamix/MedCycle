const THEMES = {
  dark: { title: 'text-white', tagline: 'text-slate-400' },
  light: { title: 'text-brand-navy', tagline: 'text-slate-500' },
};

export default function Logo({ theme = 'dark', showTagline = false }) {
  const colors = THEMES[theme] ?? THEMES.dark;

  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-teal text-white shadow-xs">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          className="h-5 w-5"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </span>
      <div className="leading-tight">
        <p className={`text-base font-semibold tracking-tight ${colors.title}`}>
          MediCycle AI
        </p>
        {showTagline && (
          <p className={`text-[11px] ${colors.tagline}`}>Pharmacy Intelligence</p>
        )}
      </div>
    </div>
  );
}
