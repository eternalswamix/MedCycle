import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/layout/Layout.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import InventoryPage from './pages/InventoryPage.jsx';
import BatchesPage from './pages/BatchesPage.jsx';
import ForecastPage from './pages/ForecastPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

// The route table: which URL shows which page.
// Every route nested inside the <Layout /> route is drawn inside Layout's
// <Outlet />, so the sidebar and header stay on screen while the page changes.
export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        {/* "/" sends visitors to the dashboard. `replace` keeps "/" out of the back-button history. */}
        <Route index element={<Navigate to="/dashboard" replace />} />

        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="inventory" element={<InventoryPage />} />
        <Route path="batches" element={<BatchesPage />} />
        <Route path="forecast" element={<ForecastPage />} />

        {/* "*" matches any other URL. */}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}