// A dashed "real content goes here" area, used while a section is not built yet.
//   label      -> what will appear here
//   hint       -> optional extra detail
//   className  -> sets the height, e.g. "h-72"
export default function PlaceholderBlock({ label, hint, className = 'h-56' }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-brand-teal/30 bg-brand-light/60 px-4 text-center ${className}`}
    >
      <p className="text-sm font-medium text-brand-navy">{label}</p>
      {hint && <p className="mt-1 max-w-sm text-xs text-brand-grey/80">{hint}</p>}
    </div>
  );
}