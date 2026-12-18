// The title block at the top of every page.
//   title        -> main heading (required)
//   description  -> one line of help text under the title
//   actions      -> optional buttons or controls shown on the right
export default function PageHeader({ title, description, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-brand-navy">{title}</h1>
        {description && (
          <p className="mt-1 max-w-2xl text-sm text-brand-grey/80">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}