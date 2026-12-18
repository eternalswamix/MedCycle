// MediCycle AI brand mark.
//   theme: 'dark'  -> for dark backgrounds, such as the navy sidebar (default)
//          'light' -> for white backgrounds
//   showTagline: set to false for a compact version
const THEMES = {
  dark: { title: 'text-white', tagline: 'text-white/60' },
  light: { title: 'text-brand-navy', tagline: 'text-brand-grey/70' },
};

export default function Logo({ theme = 'dark', showTagline = true }) {
  const colors = THEMES[theme] ?? THEMES.dark;

  return (
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-teal text-white shadow-sm">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          className="h-6 w-6"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </span>
      <div className="leading-tight">
        <p className={`text-base font-semibold tracking-tight ${colors.title}`}>MediCycle AI</p>
        {showTagline && (
          <p className={`text-[11px] ${colors.tagline}`}>Predict. Prevent. Preserve.</p>
        )}
      </div>
    </div>
  );
}