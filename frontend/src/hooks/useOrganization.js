import { useContext } from 'react';
import { OrganizationContext } from '../context/OrganizationContext.js';

// The one-line way for any component to read the organization data:
//
//   const { organization, terminology, switchOrganization } = useOrganization();
//
// It must be used inside <OrganizationProvider> (see main.jsx).
export function useOrganization() {
  const context = useContext(OrganizationContext);

  if (context === null) {
    throw new Error('useOrganization must be used inside <OrganizationProvider>.');
  }

  return context;
}