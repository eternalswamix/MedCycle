import { useCallback, useEffect, useMemo, useState } from 'react';
import { OrganizationContext } from './OrganizationContext.js';
import { useAuth } from '../hooks/useAuth.js';
import { prefetchWorkspaceData } from '../services/api.js';

function getOrgStorageKey(userId) {
  return userId ? `medicycle.org.${userId}` : 'medicycle.org';
}

function getStoreStorageKey(userId) {
  return userId ? `medicycle.store.${userId}` : 'medicycle.store';
}

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function buildTerminology(orgType) {
  if (orgType === 'hospital') {
    return {
      usageHistory: 'Ward Usage',
      usageDescription: 'medicines issued across hospital wards',
    };
  }
  if (orgType === 'clinic') {
    return {
      usageHistory: 'Dispensary Usage',
      usageDescription: 'medicines dispensed to clinic patients',
    };
  }
  return {
    usageHistory: 'Sales History',
    usageDescription: 'medicines dispensed over the counter',
  };
}

export default function OrganizationProvider({ children }) {
  const { authUser, profile, organizations, refreshWorkspace } = useAuth();
  const userId = authUser?.id || null;

  const [selectedOrgId, setSelectedOrgId] = useState(() =>
    readStorage(getOrgStorageKey(userId))
  );
  const [selectedStoreId, setSelectedStoreId] = useState(() =>
    readStorage(getStoreStorageKey(userId))
  );

  const activeOrganization = useMemo(() => {
    if (!organizations || organizations.length === 0) return null;

    const storedMatch = organizations.find((o) => o.id === selectedOrgId);
    if (storedMatch) return storedMatch;

    const savedMatch = organizations.find(
      (o) => o.id === readStorage(getOrgStorageKey(userId))
    );
    if (savedMatch) return savedMatch;

    const defaultMatch = organizations.find(
      (o) => o.id === profile?.default_organization_id
    );
    return defaultMatch || organizations[0];
  }, [organizations, selectedOrgId, profile?.default_organization_id, userId]);

  const authorizedStores = useMemo(
    () => activeOrganization?.stores ?? [],
    [activeOrganization]
  );

  const activeStore = useMemo(() => {
    if (authorizedStores.length === 0) return null;

    const memMatch = authorizedStores.find((s) => s.id === selectedStoreId);
    if (memMatch) return memMatch;

    const savedMatch = authorizedStores.find(
      (s) => s.id === readStorage(getStoreStorageKey(userId))
    );
    if (savedMatch) return savedMatch;

    const defaultMatch = authorizedStores.find(
      (s) => s.id === profile?.default_store_id
    );
    if (defaultMatch) return defaultMatch;

    return authorizedStores.find((s) => s.is_primary) || authorizedStores[0];
  }, [authorizedStores, selectedStoreId, profile?.default_store_id, userId]);

  const activeStoreId = activeStore?.id ?? null;

  useEffect(() => {
    if (!authUser?.id || !activeOrganization?.id) return;
    prefetchWorkspaceData(activeOrganization.id, activeStoreId);
  }, [authUser?.id, activeOrganization?.id, activeStoreId]);

  const switchOrganization = useCallback(
    (nextOrgId) => {
      const targetOrg = organizations.find((o) => o.id === nextOrgId);
      if (!targetOrg) return;
      setSelectedOrgId(targetOrg.id);
      writeStorage(getOrgStorageKey(userId), targetOrg.id);

      const nextStores = targetOrg.stores ?? [];
      const primaryStore = nextStores.find((s) => s.is_primary) || nextStores[0] || null;
      const nextStoreId = primaryStore?.id ?? null;
      setSelectedStoreId(nextStoreId);
      writeStorage(getStoreStorageKey(userId), nextStoreId);
    },
    [organizations, userId]
  );

  const switchStore = useCallback(
    (nextStoreId) => {
      const targetStore = authorizedStores.find((s) => s.id === nextStoreId);
      if (!targetStore) return;
      setSelectedStoreId(targetStore.id);
      writeStorage(getStoreStorageKey(userId), targetStore.id);
    },
    [authorizedStores, userId]
  );

  const activePermissions = useMemo(
    () => activeStore?.permissions ?? activeOrganization?.permissions ?? [],
    [activeStore, activeOrganization]
  );

  const activeRole = activeStore?.effective_role ?? activeOrganization?.role ?? null;

  const permissionsSet = useMemo(
    () => new Set(activePermissions),
    [activePermissions]
  );

  const can = useCallback(
    (permission) => permissionsSet.has(permission),
    [permissionsSet]
  );

  const value = useMemo(() => {
    const terminology = buildTerminology(activeOrganization?.org_type);
    const registrationMode = activeOrganization?.registration_mode || 'single_pharmacy';
    const isMultiStore = registrationMode === 'multi_store';
    const isSinglePharmacy = !isMultiStore;

    return {
      organization: activeOrganization,
      store: activeStore,
      organizations,
      stores: authorizedStores,
      registrationMode,
      isMultiStore,
      isSinglePharmacy,
      role: activeRole,
      permissions: activePermissions,
      can,
      terminology,
      switchOrganization,
      selectOrganization: switchOrganization,
      switchStore,
      refreshWorkspace,
    };
  }, [
    activeOrganization,
    activeStore,
    activeRole,
    activePermissions,
    organizations,
    authorizedStores,
    can,
    switchOrganization,
    switchStore,
    refreshWorkspace,
  ]);

  return (
    <OrganizationContext.Provider value={value}>
      {children}
    </OrganizationContext.Provider>
  );
}
