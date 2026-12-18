import { useState } from 'react';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import Icon from '../components/ui/Icon.jsx';

// ---------------------------------------------------------------------------
// SYNTHETIC SAMPLE DATA. No real records. Replaced by mock/API data in Goal 5.
// ---------------------------------------------------------------------------
const SAMPLE_MEDICINES = [
  { id: 'med-1', name: 'Paracetamol 500 mg Tablets', category: 'Analgesic', unit: 'Tablet', reorderLevel: 400, stock: 1850 },
  { id: 'med-2', name: 'Amoxicillin 500 mg Capsules', category: 'Antibiotic', unit: 'Capsule', reorderLevel: 300, stock: 280 },
  { id: 'med-3', name: 'Metformin 500 mg Tablets', category: 'Antidiabetic', unit: 'Tablet', reorderLevel: 500, stock: 960 },
  { id: 'med-4', name: 'Omeprazole 20 mg Capsules', category: 'Antacid', unit: 'Capsule', reorderLevel: 250, stock: 640 },
  { id: 'med-5', name: 'Oral Rehydration Salts', category: 'Rehydration', unit: 'Sachet', reorderLevel: 200, stock: 180 },
  { id: 'med-6', name: 'Amlodipine 5 mg Tablets', category: 'Cardiovascular', unit: 'Tablet', reorderLevel: 350, stock: 720 },
  { id: 'med-7', name: 'Salbutamol 100 mcg Inhaler', category: 'Respiratory', unit: 'Inhaler', reorderLevel: 60, stock: 150 },
  { id: 'med-8', name: 'Insulin Glargine 100 IU/mL', category: 'Antidiabetic', unit: 'Vial', reorderLevel: 40, stock: 55 },
];

// Build the category list once from the data (sorted, no duplicates).
const CATEGORIES = [...new Set(SAMPLE_MEDICINES.map((medicine) => medicine.category))].sort();

export default function InventoryPage() {
  // "State" is a value React remembers. When it changes, the page redraws.
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');

  const normalizedQuery = query.trim().toLowerCase();
  const visibleMedicines = SAMPLE_MEDICINES.filter((medicine) => {
    const matchesCategory = category === 'all' || medicine.category === category;
    const matchesQuery = medicine.name.toLowerCase().includes(normalizedQuery);
    return matchesCategory && matchesQuery;
  });

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Search, filter and manage the medicine catalog."
        actions={
          <button
            type="button"
            disabled
            title="Coming soon: the Add Medicine form is built in a later step"
            className="inline-flex items-center gap-2 rounded-lg bg-brand-teal px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Icon name="plus" className="h-4 w-4" />
            Add Medicine
          </button>
        }
      />

      <Panel
        title="Medicine catalog"
        description="Sample data only. Add, edit and delete arrive in a later step."
        bodyClassName="p-0"
      >
        {/* Search and filter controls */}
        <div className="flex flex-col gap-3 border-b border-brand-navy/10 p-5 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-grey/60">
              <Icon name="search" className="h-4 w-4" />
            </span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search medicines…"
              aria-label="Search medicines"
              className="w-full rounded-lg border border-brand-navy/20 bg-white py-2 pl-9 pr-3 text-sm text-brand-navy placeholder:text-brand-grey/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal"
            />
          </div>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-brand-navy/20 bg-white px-3 py-2 text-sm text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal"
          >
            <option value="all">All categories</option>
            {CATEGORIES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <p className="px-5 pt-3 text-xs text-brand-grey/80" aria-live="polite">
          Showing {visibleMedicines.length} of {SAMPLE_MEDICINES.length} medicines
        </p>

        <div className="overflow-x-auto p-5 pt-3">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-brand-light text-xs uppercase tracking-wide text-brand-navy">
              <tr>
                <th className="rounded-l-lg px-4 py-3 font-semibold">Medicine</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold">Unit</th>
                <th className="px-4 py-3 text-right font-semibold">Reorder level</th>
                <th className="px-4 py-3 text-right font-semibold">In stock</th>
                <th className="rounded-r-lg px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleMedicines.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-brand-grey/80">
                    No medicines match your search. Try a different name or category.
                  </td>
                </tr>
              ) : (
                visibleMedicines.map((medicine) => {
                  const isLow = medicine.stock <= medicine.reorderLevel;
                  return (
                    <tr key={medicine.id} className="border-t border-brand-navy/10">
                      <td className="px-4 py-3 font-medium text-brand-navy">{medicine.name}</td>
                      <td className="px-4 py-3">{medicine.category}</td>
                      <td className="px-4 py-3">{medicine.unit}</td>
                      <td className="px-4 py-3 text-right">
                        {medicine.reorderLevel.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="font-semibold text-brand-navy">
                          {medicine.stock.toLocaleString('en-IN')}
                        </span>
                        {isLow && (
                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            At or below reorder level
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            disabled
                            title="Coming soon"
                            aria-label={`Edit ${medicine.name}`}
                            className="rounded-lg p-2 text-brand-navy hover:bg-brand-light disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Icon name="edit" className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled
                            title="Coming soon"
                            aria-label={`Delete ${medicine.name}`}
                            className="rounded-lg p-2 text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Icon name="trash" className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}