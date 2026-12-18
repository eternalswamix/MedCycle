import { useCallback, useMemo, useState } from 'react';
import { OrganizationContext } from './OrganizationContext.js';
import {
  ORGANIZATIONS,
  DEFAULT_ORGANIZATION_ID,
  getOrganizationById,
} from '../config/organizations.js';

// The key under which the choice is saved in the browser's localStorage.
const STORAGE_KEY = 'medicycle.organizationId';

// Works out which organization to start with.
// Falls back to the default (Sunrise Community Pharmacy) if the saved value
// is missing, no longer valid, or if localStorage is blocked or unavailable.
function readInitialOrganizationId() {
  try {
    const savedId = window.localStorage.getItem(STORAGE_KEY);

    if (savedId === null) {
      return DEFAULT_ORGANIZATION_ID;
    }

    if (getOrganizationById(savedId)) {
      return savedId;
    }

    // The saved value is not a known organization (old placeholder ID,
    // edited by hand, etc.). Remove it so it does not linger.
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // localStorage can throw in private browsing or when blocked.
    // The app still works, it just won't remember the choice.
  }

  return DEFAULT_ORGANIZATION_ID;
}

function saveOrganizationId(id) {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Not critical if saving fails.
  }
}

export default function OrganizationProvider({ children }) {
  // Only the ID is stored in state. The full organization object is looked up
  // from the config, so there is a single source of truth.
  // Passing a function to useState means it runs only once, on first render.
  const [organizationId, setOrganizationId] = useState(readInitialOrganizationId);

  // Switch to another organization. Unknown IDs are ignored, so the app can
  // never end up with an organization that does not exist.
  const switchOrganization = useCallback((id) => {
    if (!getOrganizationById(id)) {
      return;
    }
    setOrganizationId(id);
    saveOrganizationId(id);
  }, []);

  const value = useMemo(() => {
    // Safe: organizationId is always validated before it reaches state.
    // The fallback is a second safety net.
    const organization =
      getOrganizationById(organizationId) ?? getOrganizationById(DEFAULT_ORGANIZATION_ID);

    return {
      organization, // the selected organization object
      organizations: ORGANIZATIONS, // both organizations, for the switcher list
      terminology: organization.terms, // e.g. terminology.usageHistory -> "Sales History" or "Ward Usage"
      switchOrganization,
      selectOrganization: switchOrganization, // alias used by the existing shell components
    };
  }, [organizationId, switchOrganization]);

  return (
    <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>
  );
}