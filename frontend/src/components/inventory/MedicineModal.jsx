import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  NumberInput,
  SelectInput,
  TextInput,
  validateCategory,
  validateGenericName,
  validateMedicineName,
  validateNumberField,
  validateStrength,
} from '../forms/index.js';
import Icon from '../ui/Icon.jsx';

const DOSAGE_FORMS = [
  'tablet',
  'capsule',
  'syrup',
  'injection',
  'cream',
  'ointment',
  'drops',
  'inhaler',
  'powder',
  'other',
];

const UNIT_TYPES = [
  'tablet',
  'capsule',
  'bottle',
  'vial',
  'strip',
  'piece',
  'pack',
  'tube',
  'sachet',
  'ampoule',
];

const STORAGE_OPTIONS = [
  { value: 'room_temp', label: 'Room Temp', hint: '15–25 °C' },
  { value: 'refrigerated', label: 'Cold Chain', hint: '2–8 °C' },
  { value: 'frozen', label: 'Frozen', hint: '< 0 °C' },
];

const DOSAGE_DEFAULT_UNIT = {
  tablet: 'tablet',
  capsule: 'capsule',
  syrup: 'bottle',
  injection: 'vial',
  cream: 'tube',
  ointment: 'tube',
  drops: 'bottle',
  inhaler: 'piece',
  powder: 'sachet',
  other: 'pack',
};

const QUICK_PRESETS = [
  {
    name: 'Dolo 650',
    generic_name: 'Paracetamol',
    dosage_form: 'tablet',
    strength: '650mg',
    category: 'Analgesic',
    unit_type: 'tablet',
    storage_condition: 'room_temp',
    unit_cost: '2.20',
    reorder_lead_time_days: '7',
  },
  {
    name: 'Augmentin 625 Duo',
    generic_name: 'Amoxicillin + Clavulanic Acid',
    dosage_form: 'tablet',
    strength: '625mg',
    category: 'Antibiotic',
    unit_type: 'tablet',
    storage_condition: 'room_temp',
    unit_cost: '18.50',
    reorder_lead_time_days: '5',
  },
  {
    name: 'Pan-D Capsule',
    generic_name: 'Pantoprazole + Domperidone',
    dosage_form: 'capsule',
    strength: '40mg/30mg',
    category: 'Gastrointestinal',
    unit_type: 'capsule',
    storage_condition: 'room_temp',
    unit_cost: '14.00',
    reorder_lead_time_days: '7',
  },
  {
    name: 'Azithral 500',
    generic_name: 'Azithromycin',
    dosage_form: 'tablet',
    strength: '500mg',
    category: 'Antibiotic',
    unit_type: 'tablet',
    storage_condition: 'room_temp',
    unit_cost: '24.00',
    reorder_lead_time_days: '5',
  },
  {
    name: 'Lantus SoloStar',
    generic_name: 'Insulin Glargine',
    dosage_form: 'injection',
    strength: '100 IU/ml',
    category: 'Antidiabetic',
    unit_type: 'vial',
    storage_condition: 'refrigerated',
    unit_cost: '620.00',
    reorder_lead_time_days: '3',
  },
  {
    name: 'Asthalin Inhaler',
    generic_name: 'Salbutamol',
    dosage_form: 'inhaler',
    strength: '100mcg',
    category: 'Respiratory',
    unit_type: 'piece',
    storage_condition: 'room_temp',
    unit_cost: '145.00',
    reorder_lead_time_days: '7',
  },
];

const DEFAULT_CATEGORY_SUGGESTIONS = [
  'Analgesic',
  'Antibiotic',
  'Gastrointestinal',
  'Antidiabetic',
  'Cardiovascular',
  'Respiratory',
  'Vitamins & Supplements',
  'Dermatology',
];

const LEAD_TIME_PRESETS = ['3', '7', '14', '30'];

const INITIAL_MED_FORM = {
  name: '',
  generic_name: '',
  dosage_form: 'tablet',
  strength: '',
  category: '',
  unit_type: 'tablet',
  storage_condition: 'room_temp',
  unit_cost: '0',
  reorder_lead_time_days: '7',
};

const STRENGTH_REGEX = /\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|%|mg\/\d*ml))\b/i;

function inferAttributesFromText(text) {
  const lower = text.toLowerCase();
  const inferred = {};

  const strengthMatch = text.match(STRENGTH_REGEX);
  if (strengthMatch) {
    inferred.strength = strengthMatch[1].replace(/\s+/g, '');
  }

  if (/\b(syrup|susp|suspension|elixir|solution)\b/.test(lower)) {
    inferred.dosage_form = 'syrup';
  } else if (/\b(cap|capsule|capsules)\b/.test(lower)) {
    inferred.dosage_form = 'capsule';
  } else if (/\b(inj|injection|vial|insulin|iv)\b/.test(lower)) {
    inferred.dosage_form = 'injection';
  } else if (/\b(cream)\b/.test(lower)) {
    inferred.dosage_form = 'cream';
  } else if (/\b(oint|ointment|gel)\b/.test(lower)) {
    inferred.dosage_form = 'ointment';
  } else if (/\b(drop|drops)\b/.test(lower)) {
    inferred.dosage_form = 'drops';
  } else if (/\b(inhaler|rotacap|respule)\b/.test(lower)) {
    inferred.dosage_form = 'inhaler';
  } else if (/\b(sachet|powder|ors)\b/.test(lower)) {
    inferred.dosage_form = 'powder';
  }

  if (/\b(insulin|vaccine|glargine|tetanus|rabies|probiotic)\b/.test(lower)) {
    inferred.storage_condition = 'refrigerated';
  }

  if (/\b(paracetamol|dolo|crocin|ibuprofen|diclofenac|aceclofenac|pain)\b/.test(lower)) {
    inferred.category = 'Analgesic';
  } else if (/\b(amoxicillin|azithromycin|augmentin|cefixime|ciprofloxacin|antibiotic)\b/.test(lower)) {
    inferred.category = 'Antibiotic';
  } else if (/\b(pantoprazole|omeprazole|rabeprazole|domperidone|pan-d|antacid)\b/.test(lower)) {
    inferred.category = 'Gastrointestinal';
  } else if (/\b(metformin|insulin|glimepiride|sitagliptin)\b/.test(lower)) {
    inferred.category = 'Antidiabetic';
  } else if (/\b(atorvastatin|amlodipine|telmisartan|losartan|aspirin)\b/.test(lower)) {
    inferred.category = 'Cardiovascular';
  } else if (/\b(salbutamol|montelukast|asthalin|budesonide|cetirizine|allegra)\b/.test(lower)) {
    inferred.category = 'Respiratory';
  } else if (/\b(vitamin|calcium|shelcal|zinc|iron|folic)\b/.test(lower)) {
    inferred.category = 'Vitamins & Supplements';
  }

  return inferred;
}

function buildFormState(editingMedicine) {
  if (!editingMedicine) return INITIAL_MED_FORM;
  return {
    name: editingMedicine.name || '',
    generic_name: editingMedicine.generic_name || '',
    dosage_form: editingMedicine.dosage_form || 'tablet',
    strength: editingMedicine.strength || '',
    category: editingMedicine.category || '',
    unit_type: editingMedicine.unit_type || 'tablet',
    storage_condition: editingMedicine.storage_condition || 'room_temp',
    unit_cost: String(editingMedicine.unit_cost ?? 0),
    reorder_lead_time_days: String(editingMedicine.reorder_lead_time_days ?? 7),
  };
}

export default function MedicineModal({
  isOpen,
  editingMedicine,
  existingMedicines = [],
  existingCategories = [],
  saving,
  serverError,
  onClose,
  onSave,
}) {
  const [form, setForm] = useState(() => buildFormState(editingMedicine));
  const [errors, setErrors] = useState({});
  const [unitManuallyChanged, setUnitManuallyChanged] = useState(Boolean(editingMedicine));
  const [storageManuallyChanged, setStorageManuallyChanged] = useState(Boolean(editingMedicine));

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, saving]);

  const categoryChips = useMemo(() => {
    const combined = [...existingCategories, ...DEFAULT_CATEGORY_SUGGESTIONS];
    return [...new Set(combined)].slice(0, 8);
  }, [existingCategories]);

  const duplicateVariantMatch = useMemo(() => {
    const targetName = form.name.trim().toLowerCase();
    const targetForm = form.dosage_form.trim().toLowerCase();
    const targetStrength = form.strength.replace(/\s+/g, '').toLowerCase();
    if (!targetName || targetName.length < 2) return null;
    return (
      existingMedicines.find(
        (m) =>
          m.id !== editingMedicine?.id &&
          m.name.trim().toLowerCase() === targetName &&
          (m.dosage_form || '').trim().toLowerCase() === targetForm &&
          (m.strength || '').replace(/\s+/g, '').toLowerCase() === targetStrength
      ) || null
    );
  }, [editingMedicine?.id, existingMedicines, form.dosage_form, form.name, form.strength]);

  const sameNameMatch = useMemo(() => {
    if (duplicateVariantMatch) return null;
    const targetName = form.name.trim().toLowerCase();
    if (!targetName || targetName.length < 2) return null;
    return (
      existingMedicines.find(
        (m) =>
          m.id !== editingMedicine?.id &&
          m.name.trim().toLowerCase() === targetName
      ) || null
    );
  }, [duplicateVariantMatch, editingMedicine?.id, existingMedicines, form.name]);

  const existingPresetKeys = useMemo(() => {
    const keys = new Set();
    for (const m of existingMedicines) {
      keys.add(
        `${m.name.trim().toLowerCase()}|${(m.dosage_form || '').trim().toLowerCase()}|${(m.strength || '').replace(/\s+/g, '').toLowerCase()}`
      );
    }
    return keys;
  }, [existingMedicines]);

  if (!isOpen || typeof document === 'undefined') return null;

  function applyPreset(preset) {
    setForm({ ...preset });
    setErrors({});
    setUnitManuallyChanged(false);
    setStorageManuallyChanged(false);
  }

  function handleNameOrGenericChange(field, value) {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (!editingMedicine) {
        const inferred = inferAttributesFromText(
          `${field === 'name' ? value : prev.name} ${field === 'generic_name' ? value : prev.generic_name}`
        );
        if (!prev.strength && inferred.strength) {
          next.strength = inferred.strength;
        }
        if (inferred.dosage_form) {
          next.dosage_form = inferred.dosage_form;
          if (!unitManuallyChanged && DOSAGE_DEFAULT_UNIT[inferred.dosage_form]) {
            next.unit_type = DOSAGE_DEFAULT_UNIT[inferred.dosage_form];
          }
        }
        if (!prev.category && inferred.category) {
          next.category = inferred.category;
        }
        if (!storageManuallyChanged && inferred.storage_condition) {
          next.storage_condition = inferred.storage_condition;
        }
      }
      return next;
    });
    setErrors((prev) => ({ ...prev, [field]: '' }));
  }

  function handleDosageChange(nextDosage) {
    setForm((prev) => ({
      ...prev,
      dosage_form: nextDosage,
      unit_type:
        !unitManuallyChanged && DOSAGE_DEFAULT_UNIT[nextDosage]
          ? DOSAGE_DEFAULT_UNIT[nextDosage]
          : prev.unit_type,
    }));
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;

    const nextErr = {
      name: duplicateVariantMatch
        ? `${duplicateVariantMatch.name} (${duplicateVariantMatch.dosage_form}, ${duplicateVariantMatch.strength}) already exists.`
        : validateMedicineName(form.name, 'Medicine name'),
      generic_name: validateGenericName(form.generic_name, 'Generic name'),
      strength: validateStrength(form.strength, 'Strength'),
      category: validateCategory(form.category, 'Therapeutic category'),
      unit_cost: validateNumberField(form.unit_cost, 'Unit cost', { min: 0 }),
      reorder_lead_time_days: validateNumberField(
        form.reorder_lead_time_days,
        'Reorder lead time',
        { integer: true, min: 1, max: 365 }
      ),
    };
    setErrors(nextErr);
    if (duplicateVariantMatch || Object.values(nextErr).some(Boolean)) return;

    onSave({
      ...form,
      name: form.name.trim(),
      generic_name: form.generic_name.trim(),
      strength: form.strength.trim(),
      category: form.category.trim() || null,
      unit_cost: Number(form.unit_cost),
      reorder_lead_time_days: Number(form.reorder_lead_time_days),
    });
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="med-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl sm:max-h-[calc(100dvh-2.5rem)] dark:border-slate-700 dark:bg-slate-900">
        {/* Sticky Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-brand-teal ring-1 ring-inset ring-teal-200/70 dark:bg-teal-950/60 dark:ring-teal-800/60">
              <Icon name="inventory" className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2
                id="med-modal-title"
                className="truncate text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {editingMedicine ? 'Edit Medicine' : 'Add Medicine to Catalog'}
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {editingMedicine
                  ? 'Update formulation, dispensing unit, or reorder thresholds.'
                  : 'Type a medicine name for auto-fill or pick a common preset below.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !saving && onClose()}
            aria-label="Close modal"
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          id="med-modal-form"
          onSubmit={handleSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {serverError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                {serverError}
              </div>
            )}

            {duplicateVariantMatch && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>
                  Duplicate blocked: <strong>{duplicateVariantMatch.name}</strong> (
                  {duplicateVariantMatch.dosage_form}, {duplicateVariantMatch.strength}) is already in
                  your catalog. Edit the existing item or add stock on the Batches page instead.
                </span>
              </div>
            )}

            {sameNameMatch && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  <strong>{sameNameMatch.name}</strong> ({sameNameMatch.dosage_form},{' '}
                  {sameNameMatch.strength || 'existing'}) is already in your catalog. Make sure the
                  dosage form or strength differs before saving.
                </span>
              </div>
            )}

            {!editingMedicine && (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Smart Quick-Fill Presets
                  </span>
                  <span className="text-[11px] text-slate-400">1-click fill</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PRESETS.map((preset) => {
                    const active = form.name === preset.name;
                    const presetKey = `${preset.name.trim().toLowerCase()}|${preset.dosage_form.toLowerCase()}|${preset.strength.replace(/\s+/g, '').toLowerCase()}`;
                    const alreadyAdded = existingPresetKeys.has(presetKey);
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        disabled={saving || alreadyAdded}
                        title={alreadyAdded ? 'Already in your catalog' : `Fill ${preset.name}`}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                          alreadyAdded
                            ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-500'
                            : active
                              ? 'border-brand-teal bg-brand-teal text-white shadow-2xs'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-brand-teal/50 hover:text-brand-teal dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {preset.name}{alreadyAdded ? ' (Added)' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Section 1: Formulation */}
            <div className="space-y-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Identity &amp; Formulation
              </p>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <TextInput
                  name="name"
                  label="Brand / display name"
                  value={form.name}
                  onChange={(e) => handleNameOrGenericChange('name', e.target.value)}
                  placeholder="e.g., Dolo 650"
                  required
                  disabled={saving}
                  error={errors.name}
                />
                <TextInput
                  name="generic_name"
                  label="Generic name"
                  value={form.generic_name}
                  onChange={(e) => handleNameOrGenericChange('generic_name', e.target.value)}
                  placeholder="e.g., Paracetamol"
                  required
                  disabled={saving}
                  error={errors.generic_name}
                />
                <SelectInput
                  name="dosage_form"
                  label="Dosage form"
                  value={form.dosage_form}
                  onChange={(e) => handleDosageChange(e.target.value)}
                  options={DOSAGE_FORMS}
                  required
                  disabled={saving}
                />
                <TextInput
                  name="strength"
                  label="Strength"
                  value={form.strength}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, strength: e.target.value }));
                    setErrors((p) => ({ ...p, strength: '' }));
                  }}
                  placeholder="e.g., 650mg"
                  maxLength={50}
                  required
                  disabled={saving}
                  error={errors.strength}
                />
              </div>

              <div className="space-y-2">
                <TextInput
                  name="category"
                  label="Therapeutic category"
                  value={form.category}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, category: e.target.value }));
                    setErrors((p) => ({ ...p, category: '' }));
                  }}
                  placeholder="Analgesic, Antibiotic, Antidiabetic..."
                  maxLength={60}
                  disabled={saving}
                  error={errors.category}
                />
                <div className="flex flex-wrap gap-1.5">
                  {categoryChips.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setForm((p) => ({ ...p, category: cat }));
                        setErrors((p) => ({ ...p, category: '' }));
                      }}
                      disabled={saving}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-medium transition ${
                        form.category === cat
                          ? 'bg-teal-500/15 text-brand-teal ring-1 ring-inset ring-brand-teal/40'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 2: Inventory & Storage */}
            <div className="space-y-3.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Dispensing, Cost &amp; Storage
              </p>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <SelectInput
                  name="unit_type"
                  label="Dispensing unit"
                  value={form.unit_type}
                  onChange={(e) => {
                    setUnitManuallyChanged(true);
                    setForm((p) => ({ ...p, unit_type: e.target.value }));
                  }}
                  options={UNIT_TYPES}
                  required
                  disabled={saving}
                />

                <NumberInput
                  name="unit_cost"
                  label="Unit cost"
                  prefix="₹"
                  min={0}
                  step="0.01"
                  value={form.unit_cost}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, unit_cost: e.target.value }));
                    setErrors((p) => ({ ...p, unit_cost: '' }));
                  }}
                  required
                  disabled={saving}
                  error={errors.unit_cost}
                />
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Storage condition
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {STORAGE_OPTIONS.map((opt) => {
                      const active = form.storage_condition === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setStorageManuallyChanged(true);
                            setForm((p) => ({ ...p, storage_condition: opt.value }));
                          }}
                          disabled={saving}
                          aria-pressed={active}
                          className={`rounded-xl border px-2 py-2 text-center transition ${
                            active
                              ? 'border-brand-teal bg-teal-50/80 text-brand-navy ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/50 dark:text-teal-200'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                          }`}
                        >
                          <p className="text-[11px] font-semibold leading-tight">{opt.label}</p>
                          <p className="mt-0.5 text-[10px] opacity-75">{opt.hint}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <NumberInput
                    name="reorder_lead_time_days"
                    label="Reorder lead time"
                    integerOnly
                    min={1}
                    max={365}
                    suffix="days"
                    value={form.reorder_lead_time_days}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, reorder_lead_time_days: e.target.value }));
                      setErrors((p) => ({ ...p, reorder_lead_time_days: '' }));
                    }}
                    required
                    disabled={saving}
                    error={errors.reorder_lead_time_days}
                  />
                  <div className="mt-1.5 flex items-center gap-1.5">
                    {LEAD_TIME_PRESETS.map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() =>
                          setForm((p) => ({ ...p, reorder_lead_time_days: days }))
                        }
                        disabled={saving}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                          form.reorder_lead_time_days === days
                            ? 'bg-teal-500/15 text-brand-teal ring-1 ring-inset ring-brand-teal/40'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {days}d
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Preview Pill */}
            {(form.name.trim() || form.generic_name.trim()) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {form.name.trim() || 'New Medicine'}
                  </span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {[form.generic_name.trim(), form.dosage_form, form.strength.trim()]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-brand-teal">
                  ₹{Number(form.unit_cost || 0).toFixed(2)} / {form.unit_type}
                </span>
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/90">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(duplicateVariantMatch)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-navy px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving
                ? 'Saving...'
                : editingMedicine
                  ? 'Save Changes'
                  : 'Add Medicine'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
