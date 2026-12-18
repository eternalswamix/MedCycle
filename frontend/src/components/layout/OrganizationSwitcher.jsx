import { useOrganization } from '../../hooks/useOrganization.js';

// A dropdown to switch between the two demo organizations.
// It reads the list from the organization context and calls switchOrganization(),
// so every component using useOrganization() updates automatically.
// A native <select> is used on purpose: it works with keyboards, screen readers
// and mobile pickers without extra code.
export default function OrganizationSwitcher() {
  const { organization, organizations, switchOrganization } = useOrganization();

  return (
    <div className="flex flex-col">
      <label
        htmlFor="organization-switcher"
        className="sr-only text-[11px] font-medium uppercase tracking-wide text-brand-grey/70 sm:not-sr-only"
      >
        Demo organization
      </label>
      <select
        id="organization-switcher"
        value={organization.id}
        onChange={(event) => switchOrganization(event.target.value)}
        className="max-w-[10.5rem] truncate rounded-lg border border-brand-navy/20 bg-white px-3 py-2 text-sm font-medium text-brand-navy shadow-sm hover:border-brand-teal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal sm:max-w-xs"
      >
        {organizations.map((org) => (
          <option key={org.id} value={org.id}>
            {org.name}
          </option>
        ))}
      </select>
    </div>
  );
}