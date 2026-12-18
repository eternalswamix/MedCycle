import { createContext } from 'react';

// The shared "box" that holds the organization data.
// It starts as null; <OrganizationProvider> fills it with real values.
// Components never read this directly. They use the useOrganization() hook.
export const OrganizationContext = createContext(null);