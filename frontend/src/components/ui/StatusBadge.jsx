import Icon from './Icon.jsx';
import { getRiskConfig } from '../../config/riskLevels.js';

// A coloured pill for a batch's risk level.
// Colours and wording come from config/riskLevels.js, so they are defined once.
//   level      -> 'LOW' | 'MEDIUM' | 'HIGH' | 'EXPIRED' | 'QUARANTINE'
//   showLabel  -> show the friendly label ("Expired") instead of the API value ("EXPIRED")
//   showNote   -> for EXPIRED and QUARANTINE, also show the isolation message below the badge
//
// EXPIRED and QUARANTINE badges get a warning icon and a stronger ring, so they
// never rely on colour alone. An unrecognised level is also treated as
// "isolate", so the UI never implies stock is safe when we are unsure.
export default function StatusBadge({ level, showLabel = false, showNote = false }) {
  const config = getRiskConfig(level);
  const text = showLabel ? config.label : config.value;
  const mustIsolate = config.requiresIsolation;

  const badge = (
    <span
      title={config.message}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${config.badgeClass} ${
        mustIsolate ? 'ring-2' : ''
      }`}
    >
      {mustIsolate && <Icon name="warning" className="h-3.5 w-3.5" />}
      {text}
    </span>
  );

  if (!showNote || !mustIsolate) {
    return badge;
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {badge}
      <p className="max-w-xs text-xs font-medium text-red-800">{config.message}</p>
    </div>
  );
}