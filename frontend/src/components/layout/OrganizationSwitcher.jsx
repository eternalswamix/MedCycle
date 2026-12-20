import { useOrganization } from '../../hooks/useOrganization.js';

export default function OrganizationSwitcher() {
  const {
    organization,
    organizations,
    store,
    stores,
    switchOrganization,
    switchStore,
  } = useOrganization();

  if (!organization) return null;

  return (
    <div className="flex items-center gap-2">
      {organizations.length > 1 ? (
        <div>
          <label htmlFor="organization-switcher" className="sr-only">
            Organization
          </label>
          <select
            id="organization-switcher"
            value={organization.id}
            onChange={(event) => switchOrganization(event.target.value)}
            aria-label="Active organization"
            className="max-w-[10rem] truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition hover:border-slate-300 focus:border-brand-teal focus:outline-none sm:max-w-[13rem]"
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <span className="hidden text-xs font-medium text-slate-600 md:inline">
          {organization.name}
        </span>
      )}

      {stores.length > 0 && (
        <div>
          <label htmlFor="store-switcher" className="sr-only">
            Store
          </label>
          <select
            id="store-switcher"
            value={store?.id ?? ''}
            onChange={(event) => switchStore(event.target.value)}
            aria-label="Active store"
            disabled={stores.length === 1}
            className="max-w-[10rem] truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition hover:border-slate-300 focus:border-brand-teal focus:outline-none disabled:opacity-80 sm:max-w-[13rem]"
          >
            {stores.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
