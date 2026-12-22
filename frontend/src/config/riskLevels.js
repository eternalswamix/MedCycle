// Risk levels for medicine batches.
//
// IMPORTANT: confirm these exact values with Madhav when the API contract
// is frozen. Risk levels are ESTIMATES, not guarantees.
//
// Safety rule: EXPIRED and QUARANTINE batches must NEVER be sold or
// dispensed. The UI must tell staff to isolate them and follow the
// authorized disposal or return protocol.

// Message shown for any batch that must not be sold or dispensed.
export const ISOLATION_MESSAGE =
  'Do not sell or dispense. Isolate this batch and follow your authorized disposal or return protocol.';

// The full details for each level, looked up by its API value.
export const RISK_LEVEL_CONFIG = {
  LOW: {
    value: 'LOW',
    label: 'Low risk',
    badgeClass: 'bg-emerald-100 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30',
    dotClass: 'bg-emerald-500',
    requiresIsolation: false,
    message: 'Estimated low expiry risk. Keep following FEFO order.',
  },
  MEDIUM: {
    value: 'MEDIUM',
    label: 'Medium risk',
    badgeClass: 'bg-amber-100 text-amber-800 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30',
    dotClass: 'bg-amber-500',
    requiresIsolation: false,
    message: 'Estimated medium expiry risk. Monitor this batch and keep following FEFO order.',
  },
  HIGH: {
    value: 'HIGH',
    label: 'High risk',
    badgeClass: 'bg-orange-100 text-orange-800 ring-orange-600/20 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/30',
    dotClass: 'bg-orange-500',
    requiresIsolation: false,
    message:
      'Estimated high expiry risk. Review this batch first, and check supplier return options while it is still in date.',
  },
  EXPIRED: {
    value: 'EXPIRED',
    label: 'Expired',
    badgeClass: 'bg-red-100 text-red-800 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-400/30',
    dotClass: 'bg-red-500',
    requiresIsolation: true,
    message: ISOLATION_MESSAGE,
  },
  QUARANTINE: {
    value: 'QUARANTINE',
    label: 'Quarantine',
    badgeClass: 'bg-purple-100 text-purple-800 ring-purple-600/20 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-400/30',
    dotClass: 'bg-purple-500',
    requiresIsolation: true,
    message: ISOLATION_MESSAGE,
  },
};

// Just the level names, in order from lowest to highest concern.
// Handy for loops, such as drawing a legend.
export const RISK_LEVELS = Object.keys(RISK_LEVEL_CONFIG);

// Used when the API sends a value we don't recognise.
// Unknown values are treated as "needs isolation" so we never wrongly
// suggest that a batch is safe to sell.
const UNKNOWN_RISK_CONFIG = {
  value: 'UNKNOWN',
  label: 'Unknown',
  badgeClass: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-700/60 dark:text-slate-200 dark:ring-slate-500/30',
  dotClass: 'bg-slate-400',
  requiresIsolation: true,
  message: `Risk level not recognised. ${ISOLATION_MESSAGE}`,
};

// Look up a level safely, e.g. getRiskConfig('HIGH').label
export function getRiskConfig(level) {
  return RISK_LEVEL_CONFIG[level] ?? UNKNOWN_RISK_CONFIG;
}

// True when a batch must be isolated and must NOT be sold or dispensed.
export function isIsolationRequired(level) {
  return getRiskConfig(level).requiresIsolation;
}