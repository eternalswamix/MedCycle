// Demo organization connected to the MediCycle backend.
export const ORGANIZATIONS = [
  {
    id: '87ed1aa7-9052-42c5-9986-4032cd7b377e',
    name: 'Sunrise Community Pharmacy',
    type: 'pharmacy',
    typeLabel: 'Retail pharmacy',
    terms: {
      usageHistory: 'Sales History',
      usageDescription: 'medicines dispensed over the counter',
    },
  },
];

export const DEFAULT_ORGANIZATION_ID = ORGANIZATIONS[0].id;

export function getOrganizationById(id) {
  return ORGANIZATIONS.find((organization) => organization.id === id) ?? null;
}
