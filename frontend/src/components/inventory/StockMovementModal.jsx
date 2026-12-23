import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  DateInput,
  NumberInput,
  SearchableSelect,
  SelectInput,
  TextInput,
  validateChannelName,
  validateNotesText,
  validateNumberField,
  validateRequired,
} from '../forms/index.js';
import Icon from '../ui/Icon.jsx';

const MODE_OPTIONS = [
  {
    value: 'pharmacy_sale',
    label: 'Dispense / Sale',
    hint: 'Retail / counter issue',
  },
  {
    value: 'hospital_ward_usage',
    label: 'Ward Usage',
    hint: 'Clinic / hospital ward',
  },
  {
    value: 'adjustment_writeoff',
    label: 'Write-off',
    hint: 'Damage, expiry, shortage',
  },
  {
    value: 'batch_recount',
    label: 'Adjust Batch',
    hint: 'Audit count correction',
    requiresBatchUpdate: true,
  },
];

const CHANNEL_PRESETS = {
  pharmacy_sale: ['Walk-in Counter', 'Prescription', 'Online / Delivery'],
  hospital_ward_usage: ['OPD', 'ICU', 'Emergency', 'General Ward'],
};

const WRITEOFF_REASON_PRESETS = [
  'Expired disposal',
  'Damaged / broken packaging',
  'Cold-chain spoilage',
  'Physical audit shortage',
];

function getLocalTodayIso() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildInitialForm(initialMedicineId = '', initialMode = 'pharmacy_sale') {
  return {
    medicine_id: initialMedicineId,
    mode: initialMode,
    batch_id: 'auto',
    quantity: '',
    new_quantity_remaining: '',
    record_date: getLocalTodayIso(),
    department_or_channel: '',
    notes: '',
  };
}

export default function StockMovementModal({
  isOpen,
  initialMedicineId = '',
  initialMode = 'pharmacy_sale',
  medicines = [],
  batches = [],
  canUpdateBatches = false,
  saving = false,
  serverError = '',
  onClose,
  onSubmitSale,
  onSubmitBatchAdjust,
}) {
  const [form, setForm] = useState(() =>
    buildInitialForm(initialMedicineId || medicines[0]?.id || '', initialMode)
  );
  const [errors, setErrors] = useState({});

  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const availableModes = useMemo(
    () => MODE_OPTIONS.filter((m) => !m.requiresBatchUpdate || canUpdateBatches),
    [canUpdateBatches]
  );

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, saving]);

  const medicineOptions = useMemo(
    () =>
      medicines.map((m) => ({
        value: m.id,
        label: m.name,
        sublabel: `${m.generic_name || ''}${m.strength ? ` · ${m.strength}` : ''} · ${m.total_active_stock ?? 0} ${m.unit_type || 'units'} active`,
      })),
    [medicines]
  );

  const selectedMedicine = useMemo(
    () => medicines.find((m) => m.id === form.medicine_id) ?? null,
    [medicines, form.medicine_id]
  );

  const unitLabel = selectedMedicine?.unit_type || 'units';
  const isRecountMode = form.mode === 'batch_recount';
  const isWriteoffMode = form.mode === 'adjustment_writeoff';

  const eligibleBatches = useMemo(() => {
    if (!form.medicine_id) return [];
    return batches
      .filter((b) => {
        if (b.medicine_id !== form.medicine_id) return false;
        if (isRecountMode) return true;
        if ((b.quantity_remaining || 0) <= 0) return false;
        if (isWriteoffMode) return b.status !== 'depleted';
        return b.status === 'active' && (!b.expiry_date || b.expiry_date >= todayIso);
      })
      .sort((a, b) => (a.expiry_date || '').localeCompare(b.expiry_date || ''));
  }, [batches, form.medicine_id, isRecountMode, isWriteoffMode, todayIso]);

  const totalEligibleStock = useMemo(
    () => eligibleBatches.reduce((sum, b) => sum + Number(b.quantity_remaining || 0), 0),
    [eligibleBatches]
  );

  const selectedSpecificBatch = useMemo(() => {
    if (!form.batch_id || form.batch_id === 'auto') return null;
    return eligibleBatches.find((b) => b.id === form.batch_id) ?? null;
  }, [eligibleBatches, form.batch_id]);

  const activeRecountBatch = useMemo(() => {
    if (!isRecountMode) return null;
    return selectedSpecificBatch || eligibleBatches[0] || null;
  }, [eligibleBatches, isRecountMode, selectedSpecificBatch]);

  const maxAllowedQty = selectedSpecificBatch
    ? Number(selectedSpecificBatch.quantity_remaining || 0)
    : totalEligibleStock;

  const fefoPlan = useMemo(() => {
    if (isRecountMode) return [];
    const qty = Number(form.quantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > maxAllowedQty) return [];

    if (selectedSpecificBatch) {
      return [
        {
          id: selectedSpecificBatch.id,
          batch_number: selectedSpecificBatch.batch_number,
          expiry_date: selectedSpecificBatch.expiry_date,
          deduct: qty,
          after: Number(selectedSpecificBatch.quantity_remaining || 0) - qty,
        },
      ];
    }

    let remaining = qty;
    const plan = [];
    for (const batch of eligibleBatches) {
      if (remaining <= 0) break;
      const avail = Number(batch.quantity_remaining || 0);
      const take = Math.min(avail, remaining);
      if (take > 0) {
        plan.push({
          id: batch.id,
          batch_number: batch.batch_number,
          expiry_date: batch.expiry_date,
          deduct: take,
          after: avail - take,
        });
        remaining -= take;
      }
    }
    return plan;
  }, [eligibleBatches, form.quantity, isRecountMode, maxAllowedQty, selectedSpecificBatch]);

  if (!isOpen || typeof document === 'undefined') return null;

  function handleModeChange(nextMode) {
    setErrors({});
    setForm((prev) => ({
      ...prev,
      mode: nextMode,
      batch_id: nextMode === 'batch_recount' ? '' : 'auto',
      department_or_channel:
        nextMode === 'pharmacy_sale' || nextMode === 'hospital_ward_usage'
          ? prev.department_or_channel
          : '',
      new_quantity_remaining: '',
    }));
  }

  function handleMedicineChange(nextMedicineId) {
    setErrors((prev) => ({ ...prev, medicine_id: '', quantity: '', new_quantity_remaining: '' }));
    setForm((prev) => ({
      ...prev,
      medicine_id: nextMedicineId,
      batch_id: prev.mode === 'batch_recount' ? '' : 'auto',
      new_quantity_remaining: '',
    }));
  }

  function handleBatchChange(nextBatchId) {
    setErrors((prev) => ({ ...prev, batch_id: '', quantity: '', new_quantity_remaining: '' }));
    const targetBatch = eligibleBatches.find((b) => b.id === nextBatchId);
    setForm((prev) => ({
      ...prev,
      batch_id: nextBatchId,
      new_quantity_remaining:
        prev.mode === 'batch_recount' && targetBatch
          ? String(targetBatch.quantity_remaining ?? 0)
          : prev.new_quantity_remaining,
    }));
  }

  const channelPresets = CHANNEL_PRESETS[form.mode] || [];

  function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;

    if (isRecountMode) {
      const targetBatch = activeRecountBatch;
      const nextErr = {
        medicine_id: validateRequired(form.medicine_id, 'Medicine'),
        batch_id: targetBatch ? '' : 'Select a batch to adjust.',
        new_quantity_remaining: targetBatch
          ? validateNumberField(form.new_quantity_remaining, 'New remaining quantity', {
              integer: true,
              min: 0,
              max: Number(targetBatch.quantity_received || 0),
            })
          : '',
      };
      setErrors(nextErr);
      if (Object.values(nextErr).some(Boolean) || !targetBatch) return;

      const parsedQty = Number(form.new_quantity_remaining);
      const nextStatus =
        parsedQty === 0 && targetBatch.status === 'active'
          ? 'depleted'
          : parsedQty > 0 && targetBatch.status === 'depleted'
            ? 'active'
            : targetBatch.status;

      onSubmitBatchAdjust({
        batch: targetBatch,
        medicineName: selectedMedicine?.name || 'medicine',
        unitLabel,
        quantity_remaining: parsedQty,
        status: nextStatus,
      });
      return;
    }

    const qtyErr = validateNumberField(form.quantity, 'Quantity', {
      integer: true,
      min: 1,
      max: maxAllowedQty > 0 ? maxAllowedQty : undefined,
    });

    const nextErr = {
      medicine_id: validateRequired(form.medicine_id, 'Medicine'),
      quantity:
        eligibleBatches.length === 0
          ? 'No stock is available to deduct for this medicine.'
          : qtyErr,
      record_date: validateRequired(form.record_date, 'Date'),
      department_or_channel:
        channelPresets.length > 0
          ? validateChannelName(form.department_or_channel, 'Channel / Ward')
          : '',
      notes: validateNotesText(
        form.notes,
        isWriteoffMode ? 'Write-off reason' : 'Notes',
        { required: isWriteoffMode }
      ),
    };
    setErrors(nextErr);
    if (Object.values(nextErr).some(Boolean)) return;

    const useAutoFefo = !selectedSpecificBatch;
    onSubmitSale({
      medicine_id: form.medicine_id,
      batch_id: selectedSpecificBatch ? selectedSpecificBatch.id : null,
      deduction_mode: useAutoFefo ? 'fefo' : 'batch',
      record_type: form.mode,
      quantity: Number(form.quantity),
      record_date: form.record_date,
      department_or_channel: form.department_or_channel.trim() || null,
      notes: form.notes.trim() || null,
    });
  }

  const batchSelectOptions = eligibleBatches.map((b) => {
    const expiredTag = b.expiry_date && b.expiry_date < todayIso ? ' · Expired' : '';
    const statusTag = b.status !== 'active' ? ` · ${b.status.replaceAll('_', ' ')}` : expiredTag;
    return {
      value: b.id,
      label: isRecountMode
        ? `${b.batch_number} (${b.quantity_remaining}/${b.quantity_received} · exp ${b.expiry_date}${statusTag})`
        : `${b.batch_number} (${b.quantity_remaining} left · exp ${b.expiry_date}${statusTag})`,
    };
  });

  const submitDisabled =
    saving ||
    !form.medicine_id ||
    (isRecountMode ? !activeRecountBatch : eligibleBatches.length === 0);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-movement-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="stock-movement-modal-title"
              className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
            >
              Record Dispensing or Stock Adjustment
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Record sales, ward usage, write-offs, or update stock counts — oldest batches are used first.
            </p>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            disabled={saving}
            aria-label="Close modal"
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {serverError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                {serverError}
              </div>
            )}

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Transaction Type
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {availableModes.map((mode) => {
                  const active = form.mode === mode.value;
                  return (
                    <button
                      key={mode.value}
                      type="button"
                      onClick={() => handleModeChange(mode.value)}
                      disabled={saving}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-brand-teal bg-teal-50/70 ring-1 ring-inset ring-brand-teal/40 dark:bg-teal-950/40'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:hover:border-slate-600'
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {mode.label}
                      </p>
                      <p className="mt-0.5 text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                        {mode.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <SearchableSelect
              name="medicine_id"
              label="Medicine"
              value={form.medicine_id}
              onChange={(e) => handleMedicineChange(e.target.value)}
              options={medicineOptions}
              required
              disabled={saving}
              error={errors.medicine_id}
            />

            {eligibleBatches.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="font-semibold">
                  {isRecountMode
                    ? 'No batches found for this medicine.'
                    : isWriteoffMode
                      ? 'No stock batches with remaining units found for this medicine.'
                      : 'No active, non-expired stock available to dispense for this medicine.'}
                </p>
                <p className="mt-1 opacity-90">
                  {isRecountMode || isWriteoffMode ? (
                    <>
                      Add a new stock batch on the{' '}
                      <Link to="/batches" onClick={onClose} className="font-semibold underline">
                        Batches page
                      </Link>{' '}
                      first.
                    </>
                  ) : (
                    <>
                      Add active stock on the{' '}
                      <Link to="/batches" onClick={onClose} className="font-semibold underline">
                        Batches page
                      </Link>
                      , or switch to <strong>Write-off</strong> / <strong>Adjust Batch</strong>.
                    </>
                  )}
                </p>
              </div>
            ) : isRecountMode ? (
              <>
                <SelectInput
                  name="batch_id"
                  label="Batch to adjust"
                  value={activeRecountBatch?.id || ''}
                  onChange={(e) => handleBatchChange(e.target.value)}
                  options={batchSelectOptions}
                  required
                  disabled={saving}
                  error={errors.batch_id}
                />

                {activeRecountBatch && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-300">
                        Current remaining:{' '}
                        <strong className="text-slate-900 dark:text-slate-100">
                          {activeRecountBatch.quantity_remaining} {unitLabel}
                        </strong>
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        Received limit: {activeRecountBatch.quantity_received} {unitLabel}
                      </span>
                    </div>

                    <div className="mt-3">
                      <NumberInput
                        name="new_quantity_remaining"
                        label="New Remaining Quantity"
                        integerOnly
                        min={0}
                        max={Number(activeRecountBatch.quantity_received || 0)}
                        suffix={unitLabel}
                        value={
                          form.new_quantity_remaining !== ''
                            ? form.new_quantity_remaining
                            : String(activeRecountBatch.quantity_remaining ?? 0)
                        }
                        onChange={(e) => {
                          setErrors((p) => ({ ...p, new_quantity_remaining: '' }));
                          setForm((p) => ({ ...p, new_quantity_remaining: e.target.value }));
                        }}
                        required
                        disabled={saving}
                        error={errors.new_quantity_remaining}
                      />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <SelectInput
                  name="batch_id"
                  label="Stock batch to use"
                  value={selectedSpecificBatch ? selectedSpecificBatch.id : 'auto'}
                  onChange={(e) => handleBatchChange(e.target.value)}
                  options={[
                    {
                      value: 'auto',
                      label: `Automatic — earliest expiring batch first (${totalEligibleStock} ${unitLabel} available)`,
                    },
                    ...batchSelectOptions,
                  ]}
                  disabled={saving}
                  hint={
                    selectedSpecificBatch
                      ? `Using stock only from batch ${selectedSpecificBatch.batch_number} (${selectedSpecificBatch.quantity_remaining} ${unitLabel} available).`
                      : `Automatically uses stock from batches expiring soonest (${eligibleBatches.length} batch${eligibleBatches.length === 1 ? '' : 'es'}).`
                  }
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <NumberInput
                    name="quantity"
                    label="Quantity"
                    integerOnly
                    min={1}
                    max={maxAllowedQty}
                    suffix={unitLabel}
                    placeholder={`Max ${maxAllowedQty}`}
                    value={form.quantity}
                    onChange={(e) => {
                      setErrors((p) => ({ ...p, quantity: '' }));
                      setForm((p) => ({ ...p, quantity: e.target.value }));
                    }}
                    required
                    disabled={saving}
                    error={errors.quantity}
                  />
                  <DateInput
                    name="record_date"
                    label="Date"
                    value={form.record_date}
                    onChange={(e) => {
                      setErrors((p) => ({ ...p, record_date: '' }));
                      setForm((p) => ({ ...p, record_date: e.target.value }));
                    }}
                    required
                    disabled={saving}
                    error={errors.record_date}
                  />
                </div>

                {fefoPlan.length > 0 && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs text-slate-700 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-slate-200">
                    <div className="flex items-center justify-between font-semibold text-teal-900 dark:text-teal-200">
                      <span>Stock update preview</span>
                      <span>
                        {maxAllowedQty} → {maxAllowedQty - Number(form.quantity)} {unitLabel}
                      </span>
                    </div>
                    <ul className="mt-1.5 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                      {fefoPlan.map((step) => (
                        <li key={step.id} className="flex items-center justify-between">
                          <span>
                            {step.batch_number} (exp {step.expiry_date})
                          </span>
                          <span className="font-medium tabular-nums">
                            −{step.deduct} → {step.after} left
                            {step.after === 0 ? ' (depleted)' : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {channelPresets.length > 0 && (
                  <div>
                    <TextInput
                      name="department_or_channel"
                      label={
                        form.mode === 'hospital_ward_usage'
                          ? 'Ward / Department (optional)'
                          : 'Sales Channel (optional)'
                      }
                      value={form.department_or_channel}
                      onChange={(e) => {
                        setErrors((p) => ({ ...p, department_or_channel: '' }));
                        setForm((p) => ({ ...p, department_or_channel: e.target.value }));
                      }}
                      placeholder={
                        form.mode === 'hospital_ward_usage'
                          ? 'e.g. ICU, OPD, Emergency'
                          : 'e.g. Walk-in Counter, Prescription'
                      }
                      maxLength={80}
                      disabled={saving}
                      error={errors.department_or_channel}
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {channelPresets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setErrors((p) => ({ ...p, department_or_channel: '' }));
                            setForm((p) => ({ ...p, department_or_channel: preset }));
                          }}
                          disabled={saving}
                          className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-brand-teal hover:bg-teal-50 hover:text-brand-teal dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <TextInput
                    name="notes"
                    label={isWriteoffMode ? 'Write-off reason' : 'Notes (optional)'}
                    value={form.notes}
                    onChange={(e) => {
                      setErrors((p) => ({ ...p, notes: '' }));
                      setForm((p) => ({ ...p, notes: e.target.value }));
                    }}
                    placeholder={
                      isWriteoffMode
                        ? 'Reason for write-off or stock deduction'
                        : 'Prescription ref, invoice #, or remarks'
                    }
                    required={isWriteoffMode}
                    maxLength={500}
                    disabled={saving}
                    error={errors.notes}
                  />
                  {isWriteoffMode && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {WRITEOFF_REASON_PRESETS.map((reason) => (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => {
                            setErrors((p) => ({ ...p, notes: '' }));
                            setForm((p) => ({ ...p, notes: reason }));
                          }}
                          disabled={saving}
                          className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-brand-teal hover:bg-teal-50 hover:text-brand-teal dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {reason}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900/80">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitDisabled}
              className="rounded-xl bg-brand-navy px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-brand-teal dark:text-slate-950"
            >
              {saving
                ? 'Saving...'
                : isRecountMode
                  ? 'Save Batch Count'
                  : isWriteoffMode
                    ? 'Record Write-off'
                    : 'Record Dispensing'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
