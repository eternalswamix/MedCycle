// A white card with an optional heading. Used to group content on every page.
//   title        -> heading text (the header is hidden if there is no title or action)
//   description  -> small text under the heading
//   action       -> something on the right of the heading, such as a legend or button
//   className    -> extra Tailwind classes, e.g. "lg:col-span-2"
//   bodyClassName-> override the default padding around the content
export default function Panel({
  title,
  description,
  action,
  children,
  className = '',
  bodyClassName = 'p-5',
}) {
  const hasHeader = Boolean(title || action);

  return (
    <section
      className={`rounded-xl border border-brand-navy/10 bg-white shadow-sm ${className}`}
    >
      {hasHeader && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-navy/10 px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold text-brand-navy">{title}</h2>}
            {description && (
              <p className="mt-0.5 text-sm text-brand-grey/80">{description}</p>
            )}
          </div>
          {action}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}