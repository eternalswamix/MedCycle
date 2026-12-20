import Logo from '../ui/Logo.jsx';

function ShowcaseAside({ title, subtitle, asideContent }) {
  return (
    <aside className="relative hidden overflow-hidden bg-gradient-to-br from-[#0b1f3a] via-[#10294b] to-[#08162a] px-10 py-12 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between xl:px-14">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full bg-teal-500/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-sky-400/10 blur-3xl"
      />

      <div className="relative z-10">
        <Logo theme="dark" />
      </div>

      <div className="relative z-10 my-auto flex flex-col items-center text-center">
        {asideContent ? (
          <div className="w-full max-w-sm text-left">
            <h2 className="text-3xl font-semibold tracking-tight text-white">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
                {subtitle}
              </p>
            )}
            <div className="mt-7">{asideContent}</div>
          </div>
        ) : (
          <>
            <div className="mb-8 flex h-36 w-36 items-center justify-center rounded-3xl border border-white/15 bg-white/[0.06] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_24px_48px_-12px_rgba(0,0,0,0.45)] backdrop-blur-md">
              <img
                src="/brand/pillsafe-emblem.png"
                alt="Pill Safe shield emblem"
                width={108}
                height={128}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                className="h-26 w-auto object-contain drop-shadow-[0_12px_24px_rgba(13,148,136,0.35)]"
              />
            </div>

            <h2 className="max-w-sm text-3xl font-semibold tracking-tight text-white">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-3 max-w-xs text-sm leading-relaxed text-slate-300">
                {subtitle}
              </p>
            )}
          </>
        )}
      </div>

      <div className="relative z-10 text-center text-xs tracking-wide text-slate-400">
        Pill Safe
      </div>
    </aside>
  );
}

export default function AuthShell({
  title,
  subtitle,
  children,
  footer,
  wide = false,
  split = false,
  asideTitle = 'Precision pharmacy inventory.',
  asideSubtitle = 'Clear visibility across stock batches, expiries, and branches.',
  asideContent = null,
  headerAction = null,
}) {
  const card = (
    <div className="mc-page-enter mc-glass-dialog rounded-3xl p-6 sm:p-8">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 pb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-brand-navy">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
          )}
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>

      {children}

      {split && footer && (
        <div className="mt-6 border-t border-slate-200/70 pt-5 text-center text-sm text-slate-600">
          {footer}
        </div>
      )}
    </div>
  );

  if (split) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-100 via-[#eef5f7] to-slate-200/80 lg:grid lg:grid-cols-12">
        <div className={wide ? 'lg:col-span-4 xl:col-span-5' : 'lg:col-span-5'}>
          <ShowcaseAside
            title={asideTitle}
            subtitle={asideSubtitle}
            asideContent={asideContent}
          />
        </div>

        <main
          className={`relative flex min-h-screen flex-col justify-center overflow-hidden px-4 sm:px-8 ${
            wide ? 'py-5 lg:col-span-8 xl:col-span-7' : 'py-8 lg:col-span-7'
          }`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-10 right-10 h-72 w-72 rounded-full bg-teal-400/20 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-10 left-10 h-72 w-72 rounded-full bg-brand-navy/10 blur-3xl"
          />

          <div className={`relative mx-auto w-full ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
            <div className="mb-5 flex justify-center lg:hidden">
              <Logo theme="light" />
            </div>
            {card}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col justify-center overflow-hidden bg-gradient-to-br from-slate-100 via-[#eef5f7] to-slate-200/80 px-4 py-10 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -left-24 h-80 w-80 rounded-full bg-teal-400/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-28 h-96 w-96 rounded-full bg-sky-900/12 blur-3xl"
      />

      <div className={`relative mx-auto w-full ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-6 flex justify-center">
          <Logo theme="light" />
        </div>

        {card}

        {footer && (
          <div className="mt-5 text-center text-sm text-slate-600">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
