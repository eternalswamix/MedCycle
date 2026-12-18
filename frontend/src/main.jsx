import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App.jsx';
import OrganizationProvider from './context/OrganizationProvider.jsx';

// The order of the wrappers matters:
//   BrowserRouter         -> lets every component below read and change the URL
//   OrganizationProvider  -> lets every component below read the selected organization
//   App                   -> the routes
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <OrganizationProvider>
        <App />
      </OrganizationProvider>
    </BrowserRouter>
  </StrictMode>,
);