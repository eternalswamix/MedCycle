// The two demo organizations used by the organization switcher.
// All data in this app is synthetic. There are no real patient records.
//
// NOTE: the `id` values are PLACEHOLDERS. When you and Madhav freeze the
// API contract, replace them with the real IDs. This is the value that will
// later be sent in the `X-Organization-Id` request header.

export const ORGANIZATIONS = [
  {
    id: 'org-sunrise-placeholder',
    name: 'Sunrise Community Pharmacy',
    type: 'pharmacy',
    typeLabel: 'Retail pharmacy',
    terms: {
      // The page label for "how much of each medicine was used".
      usageHistory: 'Sales History',
      usageDescription: 'medicines dispensed over the counter',
    },
  },
  {
    id: 'org-city-general-placeholder',
    name: 'City General Hospital Pharmacy',
    type: 'hospital',
    typeLabel: 'Hospital pharmacy',
    terms: {
      usageHistory: 'Ward Usage',
      usageDescription: 'medicines issued to hospital wards',
    },
  },
];

// The organization selected the first time the app opens.
export const DEFAULT_ORGANIZATION_ID = ORGANIZATIONS[0].id;

// Finds an organization by its id. Returns null if there is no match.
export function getOrganizationById(id) {
  return ORGANIZATIONS.find((organization) => organization.id === id) ?? null;
}