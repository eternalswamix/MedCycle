const THEMES = {
  dark: {
    wordmarkSrc: '/brand/pillsafe-wordmark-dark.png',
    tagline: 'text-slate-400',
  },
  light: {
    wordmarkSrc: '/brand/pillsafe-wordmark-light.png',
    tagline: 'text-slate-500',
  },
};

export default function Logo({ theme = 'dark', showTagline = false, showWordmark = true }) {
  const styles = THEMES[theme] ?? THEMES.dark;

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <img
        src="/brand/pillsafe-icon.png"
        alt="Pill Safe emblem"
        width={34}
        height={40}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        className="h-9 w-auto shrink-0 object-contain drop-shadow-xs"
      />
      {showWordmark && (
        <div className="flex flex-col leading-none">
          <img
            src={styles.wordmarkSrc}
            alt="Pill Safe"
            width={104}
            height={24}
            loading="eager"
            decoding="sync"
            fetchPriority="high"
            className="h-6 w-auto object-contain"
          />
          {showTagline && (
            <span className={`mt-1 text-[10px] font-medium tracking-wide ${styles.tagline}`}>
              Predict. Prevent. Preserve.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
