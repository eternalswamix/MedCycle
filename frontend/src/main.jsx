import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App.jsx';
import ErrorBoundary from './components/ui/ErrorBoundary.jsx';
import AuthProvider from './context/AuthProvider.jsx';
import OrganizationProvider from './context/OrganizationProvider.jsx';
import PreferencesProvider from './context/PreferencesProvider.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <PreferencesProvider>
          <AuthProvider>
            <OrganizationProvider>
              <App />
            </OrganizationProvider>
          </AuthProvider>
        </PreferencesProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
);
