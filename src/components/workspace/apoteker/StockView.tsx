import { useState } from 'react';
import { useStore } from '@nanostores/react';
import {
  Archive,
  Boxes,
  Download,
  History,
  PackagePlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import Select from '../../ui/react/Select';
import Drawer from '../../ui/react/Drawer';
import CurrencyInput from '../../ui/react/CurrencyInput';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import RefreshButton from '../../ui/react/RefreshButton';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import {
  $catalog,
  $stock,
  $stockMovements,
  addDrugEntry,
  addStock,
  medicineCodeExists,
  nextMedicineCode,
  restoreMedicine,
  saveStockEntry,
  softDeleteMedicine,
} from '../../../stores/clinic';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  MEDICINE_UNITS,
  STOCK_THRESHOLD,
  defaultDosageOptionsFor,
  etiketOf,
  isLowStock,
  isValidMedicineCode,
  normalizeMedicineCode,
  stockStatusOf,
  type DrugRoute,
} from '../../../stores/seed';
import { formatIDR } from '../../../lib/format';
import { formatDmy, todayIso } from '../../../lib/date';
import { downloadKartuStokPdf, kartuStokFilename } from '../../../lib/kartuStokPdf';
import { focusFirstInvalid } from '../../../lib/formFocus';
import { isDesktopApp } from '../../../lib/platform';

interface IngredientDraft {
  medicineId: string;
  qty: string;
}

interface StockEdit {
  original: string;
  name: string;
  code: string;
  price: string;
  count: string;
  unit: string;
  dosageOptions: string[];
  isCompound: boolean;
  ingredients: IngredientDraft[];
}

interface DrugDraft {
  name: string;
  code: string;
  route: DrugRoute;
  dosage: string;
  price: string;
  count: string;
  unit: string;
  dosageOptions: string[];
  isCompound: boolean;
  ingredients: IngredientDraft[];
  customDose: string;
}

const routeOptions = (
  t: (key: TranslationKey) => string,
): { value: DrugRoute; label: string }[] => [
  { value: 'oral', label: t('stock.routeOral') },
  { value: 'topical', label: t('stock.routeTopical') },
  { value: 'compounded', label: t('stock.routeCompounded') },
  { value: 'skincare', label: t('stock.routeSkincare') },
];

interface MedicineExtrasProps {
  value: {
    name?: string;
    unit: string;
    dosageOptions: string[];
    isCompound: boolean;
    ingredients: IngredientDraft[];
  };
  candidates: string[];
  t: (key: TranslationKey) => string;
  onChange: (next: {
    unit?: string;
    dosageOptions?: string[];
    isCompound?: boolean;
    ingredients?: IngredientDraft[];
  }) => void;
}

function MedicineExtras({ value, candidates, t, onChange }: MedicineExtrasProps) {
  const [newDose, setNewDose] = useState('');
  const cleanCandidates = candidates.filter(
    (name) => name && name !== value.name,
  );

  const addDose = (dose: string) => {
    const text = dose.trim();
    if (!text || value.dosageOptions.includes(text)) return;
    onChange({ dosageOptions: [...value.dosageOptions, text] });
  };

  const changeUnit = (unit: string) => {
    onChange({ unit, dosageOptions: defaultDosageOptionsFor(unit) });
  };

  const addIngredient = () => {
    onChange({ ingredients: [...value.ingredients, { medicineId: '', qty: '1' }] });
  };

  const updateIngredient = (index: number, patch: Partial<IngredientDraft>) => {
    onChange({
      ingredients: value.ingredients.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    });
  };

  return (
    <div className="space-y-3 rounded-sm border border-border bg-surface-alt p-3">
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          {t('stock.fieldUnit')}
        </span>
        <Select
          value={value.unit || 'pcs'}
          ariaLabel={t('stock.fieldUnit')}
          size="xs"
          options={MEDICINE_UNITS.map((unit) => ({ value: unit, label: unit }))}
          onChange={changeUnit}
        />
      </label>

      <div>
        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          {t('stock.dosageOptions')}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {value.dosageOptions.map((dose) => (
            <span
              key={dose}
              className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-2 py-1 text-[11px] text-ink"
            >
              {dose}
              <button
                type="button"
                aria-label={`Hapus dosis ${dose}`}
                onClick={() =>
                  onChange({ dosageOptions: value.dosageOptions.filter((item) => item !== dose) })
                }
                className="text-muted hover:text-danger-ink"
              >
                ×
              </button>
            </span>
          ))}
          {value.dosageOptions.length === 0 && (
            <span className="text-[11px] text-muted">{t('stock.dosageOptionsEmpty')}</span>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            value={newDose}
            onChange={(event) => setNewDose(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addDose(newDose);
                setNewDose('');
              }
            }}
            placeholder={t('stock.dosageAddPlaceholder')}
            aria-label={t('stock.dosageAddPlaceholder')}
            className="h-8 min-w-0 flex-1 rounded-sm border border-border bg-surface px-2 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
          />
          <button
            type="button"
            onClick={() => {
              addDose(newDose);
              setNewDose('');
            }}
            className="h-8 shrink-0 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
          >
            {t('stock.dosageAdd')}
          </button>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {defaultDosageOptionsFor(value.unit)
            .filter((dose) => !value.dosageOptions.includes(dose))
            .map((dose) => (
              <button
                key={dose}
                type="button"
                onClick={() => addDose(dose)}
                className="rounded-sm border border-dashed border-border px-1.5 py-0.5 text-[10px] text-muted hover:border-brand hover:text-ink"
              >
                + {dose}
              </button>
            ))}
        </div>
      </div>

      <label className="flex items-start gap-2 rounded-sm border border-border bg-surface px-2.5 py-2">
        <input
          type="checkbox"
          checked={value.isCompound}
          onChange={(event) => onChange({ isCompound: event.target.checked })}
          className="mt-0.5 h-4 w-4 rounded-sm border border-border accent-brand"
        />
        <span>
          <span className="block text-[12px] font-medium text-ink">{t('stock.compound')}</span>
          <span className="block text-[10.5px] leading-relaxed text-muted">
            {t('stock.compoundHint')}
          </span>
        </span>
      </label>

      {value.isCompound && (
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('stock.ingredients')}
            </span>
            <button
              type="button"
              onClick={addIngredient}
              className="h-7 rounded-sm border border-border bg-surface px-2 text-[10.5px] font-medium text-ink hover:bg-sand"
            >
              + {t('stock.ingredientAdd')}
            </button>
          </div>
          {value.ingredients.length === 0 ? (
            <p className="mt-1 text-[10.5px] text-muted">{t('stock.ingredientEmpty')}</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {value.ingredients.map((ingredient, index) => (
                <li key={index} className="flex items-center gap-1.5">
                  <div className="min-w-0 flex-1">
                    <input
                      value={ingredient.medicineId}
                      onChange={(event) => updateIngredient(index, { medicineId: event.target.value })}
                      list={`ingredient-list-${index}`}
                      placeholder={t('stock.ingredientPick')}
                      aria-label={t('stock.ingredientPick')}
                      className="h-8 w-full rounded-sm border border-border bg-surface px-2 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                    />
                    <datalist id={`ingredient-list-${index}`}>
                      {cleanCandidates.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                    <p className="mt-0.5 text-[10px] text-muted">
                      {t('stock.ingredientPickHint')}
                    </p>
                  </div>
                  <input
                    value={ingredient.qty}
                    onChange={(event) =>
                      updateIngredient(index, { qty: event.target.value.replace(/\D/g, '') })
                    }
                    inputMode="numeric"
                    placeholder="1"
                    aria-label={t('stock.ingredientQty')}
                    className="h-8 w-14 shrink-0 rounded-sm border border-border bg-surface px-2 font-mono text-[11px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                  />
                  <button
                    type="button"
                    aria-label={`Hapus bahan ${ingredient.medicineId || index + 1}`}
                    onClick={() =>
                      onChange({ ingredients: value.ingredients.filter((_, rowIndex) => rowIndex !== index) })
                    }
                    className="flex h-8 w-7 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-danger-bg hover:text-danger-ink"
                  >
                    <Trash2 size={11} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const stockDisplay = (
  count: number | null,
  unit: string,
  t: (key: TranslationKey) => string,
) => {
  const status = stockStatusOf(count);
  if (status === 'unlimited') {
    return { text: t('stock.unlimitedCount'), badge: t('stock.availableBadge'), danger: false };
  }
  if (status === 'out') {
    return { text: `0 ${unit}`, badge: t('stock.outBadge'), danger: true };
  }
  if (status === 'low') {
    return { text: `${count} ${unit}`, badge: t('stock.lowBadge'), danger: true };
  }
  return { text: `${count} ${unit}`, badge: t('stock.availableBadge'), danger: false };
};

export default function StockView() {
  const stockAll = useStore($stock);
  const catalog = useStore($catalog);
  const movements = useStore($stockMovements);
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  const [historyName, setHistoryName] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const stock = stockAll.filter((item) => !item.deletedAt);
  const archived = stockAll.filter((item) => Boolean(item.deletedAt));
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'pick' | 'amount' | null>(null);
  const [stockOpen, setStockOpen] = useState(false);
  const [editing, setEditing] = useState<StockEdit | null>(null);
  const [editError, setEditError] = useState('');
  const [editInvalidField, setEditInvalidField] = useState<'name' | 'code' | 'price' | null>(null);
  const [draft, setDraft] = useState<DrugDraft | null>(null);
  const [draftError, setDraftError] = useState('');
  const [draftInvalidField, setDraftInvalidField] = useState<'name' | 'code' | 'price' | null>(null);
  const [globalHistoryOpen, setGlobalHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyType, setHistoryType] = useState<'all' | 'in' | 'out'>('all');
  const { lang, t } = useI18n();
  const desktop = typeof window !== 'undefined' && isDesktopApp();

  const drugOf = (name: string) => catalog.find((drug) => drug.name === name);

  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);

  
  const clean = query.trim().toLowerCase();
  const visible = clean
    ? stock.filter((item) => {
        const drug = drugOf(item.name);
        return (
          item.name.toLowerCase().includes(clean) ||
          String(item.code ?? drug?.code ?? '').toLowerCase().includes(clean) ||
          (drug ? etiketOf(drug.route).toLowerCase().includes(clean) : false)
        );
      })
    : stock;
  const page = usePagination(visible.length);
  const visibleRows = visible.slice(page.start, page.end);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;
  const lowCount = stock.filter((item) => isLowStock(item.count)).length;
  const totalUnits = stock.reduce((sum, item) => sum + (item.count ?? 0), 0);
  const selectedStock = pick ? stock.find((item) => item.name === pick) : undefined;
  const selectedUnlimited = selectedStock?.count === null;

  const submit = () => {
    const name = pick.trim();
    const value = Number(amount.replace(/\D/g, ''));
    if (!name) {
      setError(t('stock.errPick'));
      setInvalidField('pick');
      focusFirstInvalid();
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError(t('stock.errAmount'));
      setInvalidField('amount');
      focusFirstInvalid();
      return;
    }
    if (selectedStock?.count === null) {
      setError(t('stock.errUnlimited'));
      setInvalidField('pick');
      focusFirstInvalid();
      return;
    }
    const unit = selectedStock?.unit ?? 'unit';
    const applied = addStock(name, value, unit);
    if (!applied) {
      setError(t('stock.errUnlimitedAdd'));
      return;
    }
    pushToast(t('stock.addedToast', { name, value, unit }));
    setPick('');
    setAmount('');
    setError('');
    setInvalidField(null);
    setStockOpen(false);
  };

  const openEdit = (name: string) => {
    const item = stock.find((entry) => entry.name === name);
    if (!item) return;
    setEditing({
      original: name,
      name,
      code: item.code ?? drugOf(name)?.code ?? nextMedicineCode(),
      price: String(drugOf(name)?.price ?? 0),
      count: item.count === null ? '' : String(item.count),
      unit: item.unit || 'pcs',
      dosageOptions:
        Array.isArray(item.dosageOptions) && item.dosageOptions.length
          ? item.dosageOptions
          : defaultDosageOptionsFor(item.unit),
      isCompound: item.isCompound === true,
      ingredients: (item.compoundIngredients ?? []).map((ingredient) => ({
        medicineId: ingredient.medicineId,
        qty: String(ingredient.qty),
      })),
    });
    setEditError('');
    setEditInvalidField(null);
  };

  const saveEdit = () => {
    if (!editing) return;
    const name = editing.name.trim();
    const code = normalizeMedicineCode(editing.code);
    const price = Number(editing.price.replace(/\D/g, ''));
    const rawCount = editing.count.trim();
    if (!name) {
      setEditError(t('stock.errName'));
      setEditInvalidField('name');
      focusFirstInvalid();
      return;
    }
    const duplicate = stock.some(
      (item) => item.name.toLowerCase() === name.toLowerCase() && item.name !== editing.original,
    );
    if (duplicate) {
      setEditError(t('stock.errNameDuplicate'));
      setEditInvalidField('name');
      focusFirstInvalid();
      return;
    }
    if (!isValidMedicineCode(code)) {
      setEditError(t('stock.codeInvalid'));
      setEditInvalidField('code');
      focusFirstInvalid();
      return;
    }
    if (medicineCodeExists(code, [editing.original, name])) {
      setEditError(t('stock.codeDuplicate'));
      setEditInvalidField('code');
      focusFirstInvalid();
      return;
    }
    if (!editing.price.trim()) {
      setEditError(t('stock.errPrice'));
      setEditInvalidField('price');
      focusFirstInvalid();
      return;
    }
    setEditInvalidField(null);
    let count: number | null;
    if (rawCount === '') {
      count = null;
    } else {
      const parsed = Number(rawCount);
      if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
        setEditError(t('stock.errCount'));
        return;
      }
      count = parsed;
    }
    const compoundIngredients = editing.isCompound
      ? editing.ingredients
          .filter((row) => row.medicineId && Number(row.qty) > 0)
          .map((row) => ({ medicineId: row.medicineId, qty: Math.max(1, Math.round(Number(row.qty))) }))
      : [];
    saveStockEntry(editing.original, {
      name,
      code,
      price,
      count,
      unit: editing.unit,
      dosageOptions: editing.dosageOptions,
      isCompound: editing.isCompound,
      compoundIngredients,
    });
    if (pick === editing.original) setPick(name);
    pushToast(t('stock.updatedToast', { name }));
    setEditing(null);
    setEditError('');
  };

  const openAdd = () => {
    setDraft({
      name: '',
      code: nextMedicineCode(),
      route: 'oral',
      dosage: '',
      price: '0',
      count: '',
      unit: 'pcs',
      dosageOptions: defaultDosageOptionsFor('pcs'),
      isCompound: false,
      ingredients: [],
      customDose: '',
    });
    setDraftError('');
    setDraftInvalidField(null);
  };

  const saveNewDrug = () => {
    if (!draft) return;
    const code = normalizeMedicineCode(draft.code);
    if (!draft.name.trim()) {
      setDraftError(t('stock.errName'));
      setDraftInvalidField('name');
      focusFirstInvalid();
      return;
    }
    if (!isValidMedicineCode(code)) {
      setDraftError(t('stock.codeInvalid'));
      setDraftInvalidField('code');
      focusFirstInvalid();
      return;
    }
    if (medicineCodeExists(code)) {
      setDraftError(t('stock.codeDuplicate'));
      setDraftInvalidField('code');
      focusFirstInvalid();
      return;
    }
    if (!draft.price.trim()) {
      setDraftError(t('stock.errPrice'));
      setDraftInvalidField('price');
      focusFirstInvalid();
      return;
    }
    const rawCount = draft.count.trim();
    let count: number | null;
    if (rawCount === '') {
      count = null;
    } else {
      const parsed = Number(rawCount);
      if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
        setDraftError(t('stock.errCount'));
        return;
      }
      count = parsed;
    }
    const compoundIngredients = draft.isCompound
      ? draft.ingredients
          .filter((row) => row.medicineId && Number(row.qty) > 0)
          .map((row) => ({ medicineId: row.medicineId, qty: Math.max(1, Math.round(Number(row.qty))) }))
      : [];
    const result = addDrugEntry({
      name: draft.name,
      code,
      route: draft.route,
      dosage: draft.dosage,
      
      application: '',
      price: Number(draft.price) || 0,
      
      count,
      unit: draft.unit,
      dosageOptions: draft.dosageOptions,
      isCompound: draft.isCompound,
      compoundIngredients,
    });
    if (!result.ok) {
      setDraftError(result.error ?? t('stock.errAddDrug'));
      return;
    }
    pushToast(t('stock.drugAddedToast', { name: draft.name.trim() }));
    setDraft(null);
    setDraftError('');
    setDraftInvalidField(null);
  };

  const historyRows = historyName
    ? movements
        .filter((row) => row.medicineName === historyName)
        .slice()
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    : [];

  const globalHistoryRows = movements
    .filter((row) => {
      if (historyType === 'in' && !(row.inQty > 0)) return false;
      if (historyType === 'out' && !(row.outQty > 0)) return false;
      const q = historyQuery.trim().toLowerCase();
      if (!q) return true;
      return [
        row.medicineName,
        row.medicineId,
        row.patientName ?? '',
        row.referenceId ?? '',
        row.note ?? '',
        row.staffName ?? '',
        row.date,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    })
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const ingredientCandidates = catalog.map((drug) => drug.name);

  const exportKartuStok = async (name: string) => {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const result = await downloadKartuStokPdf(name, kartuStokFilename(name, todayIso()), undefined, lang);
      pushToast(
        result === 'downloaded' ? t('stock.kartuStokDownloaded') : t('stock.kartuStokFailed'),
        result === 'failed' ? 'error' : 'success',
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const deleteMedicine = (name: string) => {
    softDeleteMedicine(name);
    pushToast(t('stock.deletedToast', { name }), 'success');
  };

  const restore = (name: string) => {
    restoreMedicine(name);
    pushToast(t('stock.restoredToast', { name }), 'success');
  };

  return (
    <div className="space-y-4">
      <section className="anim-fade-up grid gap-2.5 sm:grid-cols-3">
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            <Boxes size={12} strokeWidth={1.8} aria-hidden="true" /> {t('stock.kpiTypes')}
          </p>
          <p className="mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums text-ink">
            {stock.length}
          </p>
        </div>
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{t('stock.kpiUnits')}</p>
          <p className="mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums text-ink">
            {totalUnits}
          </p>
        </div>
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            <TriangleAlert size={12} strokeWidth={1.8} aria-hidden="true" /> {t('stock.kpiLow')}
          </p>
          <p
            className={`mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums ${
              lowCount > 0 ? 'text-danger-ink' : 'text-ink'
            }`}
          >
            {lowCount}
          </p>
        </div>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{t('stock.inventoryEyebrow')}</p>
            <p className="mt-0.5 text-[13px] font-semibold text-ink">{t('stock.listTitle')}</p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {me.role === 'superadmin' && (
            <div className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface p-0.5" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'active'}
                onClick={() => setTab('active')}
                className={`h-8 rounded-sm px-2.5 text-[11px] font-medium ${tab === 'active' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'}`}
              >
                {t('common.activeTab')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'archive'}
                onClick={() => setTab('archive')}
                className={`inline-flex h-8 items-center gap-1 rounded-sm px-2.5 text-[11px] font-medium ${tab === 'archive' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'}`}
              >
                <Archive size={11} strokeWidth={1.8} aria-hidden="true" /> {t('common.archiveTab')}
              </button>
            </div>
          )}
          <RefreshButton />
          <button
            type="button"
            onClick={() => {
              setHistoryQuery('');
              setHistoryType('all');
              setGlobalHistoryOpen(true);
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <History size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('stock.globalHistory')}
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setInvalidField(null);
              setStockOpen(true);
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <PackagePlus size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('stock.addStock')}
          </button>
          <div className="relative w-full sm:w-[260px]">
            <Search
              size={14}
              strokeWidth={1.7}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                page.setPage(1);
              }}
              placeholder={t('stock.searchPlaceholder')}
              aria-label={t('stock.searchAria')}
              className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            {t('stock.addDrug')}
          </button>
          </div>
        </div>

        {tab === 'archive' ? (
          archived.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12px] text-muted">{t('common.archiveEmpty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {archived.map((item) => (
                <li key={item.name} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-[12px] text-ink">{item.name}</p>
                    <p className="mt-0.5 font-mono text-[10px] tabular-nums text-muted">
                      {item.code ?? drugOf(item.name)?.code ?? '—'} · {t('common.deletedAt')} {item.deletedAt ? formatDmy(item.deletedAt.slice(0, 10)) : '—'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => restore(item.name)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                  >
                    <RotateCcw size={11} strokeWidth={1.9} aria-hidden="true" /> {t('common.restore')}
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : visible.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12px] text-muted">
            {t('stock.emptyFiltered')}
          </p>
        ) : (
          <>
            <div className="scroll-slim hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th className="px-4 py-2.5 font-semibold">{t('stock.code')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('stock.colDrug')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('stock.colLabel')}</th>
                    <th className="px-4 py-2.5 text-right font-semibold">{t('stock.colPrice')}</th>
                    <th className="px-4 py-2.5 text-right font-semibold">{t('stock.colStock')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('stock.colStatus')}</th>
                    <th className="px-4 py-2.5 text-right font-semibold">{t('stock.colAction')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((item) => {
                    const drug = drugOf(item.name);
                    const view = stockDisplay(item.count, item.unit, t);
                    return (
                      <tr key={item.name} className="border-b border-border last:border-b-0 hover:bg-surface-alt">
                        <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                          {item.code ?? drug?.code ?? '—'}
                        </td>
                        <td className="px-4 py-2.5 text-[12px] text-ink">
                          {item.name}
                          {item.isCompound && (
                            <span className="ml-1.5 rounded-sm bg-sand px-1 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] text-sand-ink">
                              {t('stock.racikanBadge')}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-[11px] text-muted">
                          {drug ? etiketOf(drug.route) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[12px] tabular-nums text-muted">
                          {formatIDR(drug?.price ?? 0)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono text-[12px] tabular-nums ${
                            view.danger ? 'text-danger-ink' : 'text-ink'
                          }`}
                        >
                          {view.text}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.05em] ${
                              view.danger ? 'bg-danger-bg text-danger-ink' : 'bg-ok-bg text-ok-ink'
                            }`}
                          >
                            {view.badge}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(item.name)}
                              aria-label={t('stock.editAria', { name: item.name })}
                              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              <Pencil size={11} strokeWidth={2} aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPick(item.name);
                                setError('');
                                setInvalidField(null);
                                setStockOpen(true);
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              <Plus size={11} strokeWidth={2} aria-hidden="true" />
                              Tambah
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryName(item.name)}
                              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                            >
                              <History size={11} strokeWidth={2} aria-hidden="true" /> {t('stock.history')}
                            </button>
                            {desktop && (
                              <button
                                type="button"
                                onClick={() => void exportKartuStok(item.name)}
                                disabled={pdfBusy}
                                className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand disabled:opacity-60"
                              >
                                <Download size={11} strokeWidth={2} aria-hidden="true" /> PDF
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteMedicine(item.name)}
                              aria-label={t('stock.deleteAria', { name: item.name })}
                              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-danger-ink hover:bg-danger-bg"
                            >
                              <Trash2 size={11} strokeWidth={2} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {visibleRows.map((item) => {
                const view = stockDisplay(item.count, item.unit, t);
                return (
                  <li key={item.name} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[12px] text-ink">{item.name}</p>
                      <p className="mt-0.5 font-mono text-[10px] tabular-nums text-muted">
                        {item.code ?? drugOf(item.name)?.code ?? '—'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        <span className={`font-mono tabular-nums ${view.danger ? 'text-danger-ink' : 'text-ink'}`}>
                          {view.text}
                        </span>
                        {' · '}
                        {view.badge}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(item.name)}
                        aria-label={`Edit data ${item.name}`}
                        className="flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        <Pencil size={11} strokeWidth={2} aria-hidden="true" />
                        {t('stock.edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPick(item.name);
                          setError('');
                          setInvalidField(null);
                          setStockOpen(true);
                        }}
                        aria-label={t('stock.addAria', { name: item.name })}
                        className="flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        <Plus size={11} strokeWidth={2} aria-hidden="true" />
                        {t('stock.add')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryName(item.name)}
                        aria-label={t('stock.historyAria', { name: item.name })}
                        className="flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        <History size={11} strokeWidth={2} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMedicine(item.name)}
                        aria-label={`Hapus ${item.name}`}
                        className="flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-danger-ink hover:bg-danger-bg"
                      >
                        <Trash2 size={11} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <TablePagination
          page={page.page}
          pageCount={page.pageCount}
          start={page.start}
          end={page.end}
          total={visible.length}
          onPageChange={page.setPage}
          noun="obat"
        />
      </section>

      <Drawer
        open={stockOpen}
        onClose={() => {
          setStockOpen(false);
          setError('');
          setInvalidField(null);
        }}
        title={t('stock.addStockTitle')}
        eyebrow={t('stock.inventoryEyebrow')}
        widthClass="sm:w-[400px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setStockOpen(false);
                setError('');
                setInvalidField(null);
              }}
              className="inline-flex h-9 items-center rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={submit}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              Tambah Stok
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[11px] leading-relaxed text-muted">
            {t('stock.addStockHelp')}
          </p>
          <label className="block" data-invalid={invalidField === 'pick' || undefined}>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('stock.colDrug')}
            </span>
            <Select
              value={pick || null}
              ariaLabel={t('stock.pickDrugAria')}
              placeholder={t('stock.pickDrugPlaceholder')}
              options={catalog.map((drug) => ({ value: drug.name, label: drug.name }))}
              onChange={(value) => {
                setPick(value);
                setError('');
                setInvalidField(null);
              }}
            />
          </label>
          {selectedUnlimited && (
            <p className="rounded-sm border border-border bg-surface-alt px-2.5 py-2 text-[11px] leading-relaxed text-muted">
              {t('stock.unlimitedNote')}
            </p>
          )}
          <label className="block" data-invalid={invalidField === 'amount' || undefined}>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('stock.amountIn')}
            </span>
            <input
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value.replace(/\D/g, ''));
                setError('');
                setInvalidField(null);
              }}
              inputMode="numeric"
              aria-invalid={invalidField === 'amount'}
              placeholder="0"
              className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>
          {error && <p className="text-[11px] text-danger-ink">{error}</p>}
          <p className="text-[10.5px] leading-relaxed text-muted">
            {t('stock.thresholdNote', { count: STOCK_THRESHOLD })}
          </p>
        </div>
      </Drawer>

      <Drawer
        open={draft !== null}
        onClose={() => {
          setDraft(null);
          setDraftError('');
        }}
        title={t('stock.addDrugTitle')}
        eyebrow={t('stock.catalogEyebrow')}
        widthClass="sm:w-[420px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setDraftError('');
              }}
              className="inline-flex h-9 items-center rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={saveNewDrug}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              {t('stock.saveDrug')}
            </button>
          </div>
        }
      >
        {draft && (
          <div className="space-y-3">
            <label className="block" data-invalid={draftInvalidField === 'name' || undefined}>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('stock.fieldName')}
              </span>
              <input
                value={draft.name}
                onChange={(event) => {
                  setDraft({ ...draft, name: event.target.value });
                  setDraftError('');
                  setDraftInvalidField(null);
                }}
                placeholder={t('stock.namePlaceholder')}
                aria-label={t('stock.nameAria')}
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <div>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('stock.code')}
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  value={draft.code}
                  onChange={(event) => {
                    setDraft({ ...draft, code: event.target.value.toUpperCase() });
                    setDraftError('');
                    setDraftInvalidField(null);
                  }}
                  placeholder="OBT-001"
                  aria-label={t('stock.code')}
                  aria-invalid={draftInvalidField === 'code'}
                  className="h-9 min-w-0 flex-1 rounded-sm border border-border bg-surface px-3 font-mono text-[12px] uppercase tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                <button
                  type="button"
                  onClick={() => {
                    setDraft({ ...draft, code: nextMedicineCode() });
                    setDraftError('');
                    setDraftInvalidField(null);
                  }}
                  className="h-9 shrink-0 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {t('stock.codeAuto')}
                </button>
              </div>
              <span className="mt-1 block text-[10.5px] text-muted">{t('stock.codeHint')}</span>
            </div>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('stock.fieldRoute')}
              </span>
              <Select
                value={draft.route}
                ariaLabel={t('stock.routeAria')}
                options={routeOptions(t)}
                onChange={(value) => setDraft({ ...draft, route: value as DrugRoute })}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('stock.fieldDosage')}
              </span>
              <input
                value={draft.dosage}
                onChange={(event) => setDraft({ ...draft, dosage: event.target.value })}
                placeholder="2 × 1 tablet"
                aria-label={t('stock.dosageAria')}
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <MedicineExtras
              value={draft}
              candidates={ingredientCandidates}
              t={t}
              onChange={(next) => setDraft({ ...draft, ...next })}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('stock.fieldPrice')}
                </span>
                <CurrencyInput
                  value={draft.price ? Number(draft.price) : null}
                  onChange={(next) => {
                    setDraft({ ...draft, price: next === null ? '' : String(next) });
                    setDraftError('');
                    setDraftInvalidField(null);
                  }}
                  placeholder="0"
                  ariaLabel={t('stock.priceAria')}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('stock.initialStock')} <span className="font-normal normal-case tracking-normal text-muted">{t('stock.optional')}</span>
                </span>
                <input
                  value={draft.count}
                  onChange={(event) => {
                    setDraft({ ...draft, count: event.target.value.replace(/\D/g, '') });
                    setDraftError('');
                  }}
                  inputMode="numeric"
                  placeholder={t('stock.unlimitedPlaceholder')}
                  aria-label={t('stock.initialStockAria')}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
            </div>
            {draftError && <p className="text-[11px] text-danger-ink">{draftError}</p>}
            <p className="text-[10.5px] leading-relaxed text-muted">
              Kosongkan stok awal untuk stok tidak terbatas (∞). Obat baru langsung muncul di
              katalog resep dokter dan daftar stok apotek. Dosis bawaan hanya saran; dokter tetap
              bisa mengubahnya per resep.
            </p>
          </div>
        )}
      </Drawer>

      <Drawer
        open={editing !== null}
        onClose={() => {
          setEditing(null);
          setEditError('');
        }}
        title={t('stock.editDrugTitle')}
        eyebrow={t('stock.inventoryEyebrow')}
        widthClass="sm:w-[380px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setEditError('');
              }}
              className="inline-flex h-9 items-center rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              Simpan
            </button>
          </div>
        }
      >
        {editing && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Nama obat
              </span>
              <input
                value={editing.name}
                onChange={(event) => {
                  setEditing({ ...editing, name: event.target.value });
                  setEditError('');
                  setEditInvalidField(null);
                }}
                aria-label={t('stock.fieldName')}
                aria-invalid={editInvalidField === 'name'}
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <div>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('stock.code')}
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  value={editing.code}
                  onChange={(event) => {
                    setEditing({ ...editing, code: event.target.value.toUpperCase() });
                    setEditError('');
                    setEditInvalidField(null);
                  }}
                  aria-label={t('stock.code')}
                  aria-invalid={editInvalidField === 'code'}
                  className="h-9 min-w-0 flex-1 rounded-sm border border-border bg-surface px-3 font-mono text-[12px] uppercase tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                <button
                  type="button"
                  onClick={() => {
                    setEditing({ ...editing, code: nextMedicineCode() });
                    setEditError('');
                    setEditInvalidField(null);
                  }}
                  className="h-9 shrink-0 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {t('stock.codeAuto')}
                </button>
              </div>
              <span className="mt-1 block text-[10.5px] text-muted">{t('stock.codeHint')}</span>
            </div>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Harga per unit
              </span>
              <CurrencyInput
                value={editing.price ? Number(editing.price) : null}
                onChange={(next) => {
                  setEditing({ ...editing, price: next === null ? '' : String(next) });
                  setEditError('');
                  setEditInvalidField(null);
                }}
                ariaLabel={t('stock.fieldPrice')}
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('stock.fieldStock')}
              </span>
              <input
                value={editing.count}
                onChange={(event) => {
                  setEditing({ ...editing, count: event.target.value.replace(/\D/g, '') });
                  setEditError('');
                }}
                inputMode="numeric"
                placeholder={t('stock.unlimitedPlaceholder')}
                aria-label={t('stock.fieldStock')}
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <MedicineExtras
              value={editing}
              candidates={ingredientCandidates}
              t={t}
              onChange={(next) => setEditing({ ...editing, ...next })}
            />
            <button
              type="button"
              onClick={() => {
                setEditing({ ...editing, count: '' });
                setEditError('');
              }}
              disabled={editing.count.trim() === ''}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('stock.setUnlimited')}
            </button>
            {editError && <p className="text-[11px] text-danger-ink">{editError}</p>}
            <p className="text-[10.5px] leading-relaxed text-muted">
              {t('stock.editHelp', { count: STOCK_THRESHOLD })}
            </p>
          </div>
        )}
      </Drawer>

      <Drawer
        open={historyName !== null}
        onClose={() => setHistoryName(null)}
        eyebrow={t('stock.history')}
        title={historyName ?? ''}
        widthClass="sm:w-[680px]"
        footer={
          historyName ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {desktop && (
                <button
                  type="button"
                  onClick={() => void exportKartuStok(historyName)}
                  disabled={pdfBusy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand disabled:opacity-60"
                >
                  <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                  {t('stock.exportKartuStok')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryName(null)}
                className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
              >
                {t('common.close')}
              </button>
            </div>
          ) : undefined
        }
      >
        {historyName && (
          <div className="space-y-3">
            <p className="text-[12px] text-muted">
              {t('stock.historyDesc', { name: historyName })}
            </p>
            <div className="scroll-slim overflow-x-auto rounded-sm border border-border">
              <table className="w-full min-w-[620px] border-collapse text-left text-[11.5px]">
                <thead>
                  <tr className="border-b border-border bg-surface-alt text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <th className="px-2.5 py-2">{t('stock.colDate')}</th>
                    <th className="px-2.5 py-2">{t('stock.colSource')}</th>
                    <th className="px-2.5 py-2">{t('stock.colPatient')}</th>
                    <th className="px-2.5 py-2">{t('stock.colUnit')}</th>
                    <th className="px-2.5 py-2 text-right">{t('stock.colIn')}</th>
                    <th className="px-2.5 py-2 text-right">{t('stock.colOut')}</th>
                    <th className="px-2.5 py-2 text-right">{t('stock.colRemaining')}</th>
                    <th className="px-2.5 py-2">{t('stock.colBatch')}</th>
                    <th className="px-2.5 py-2">{t('stock.colStaff')}</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-3 py-6 text-center text-[11.5px] text-muted">
                        {t('stock.historyEmpty')}
                      </td>
                    </tr>
                  ) : (
                    historyRows.map((row) => (
                      <tr key={row.id} className="border-b border-border last:border-b-0">
                        <td className="px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-muted">{formatDmy(row.date.slice(0, 10))}</td>
                        <td className="px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-muted">
                          {row.referenceId ?? row.note ?? '—'}
                          {row.referenceId && row.note ? (
                            <span className="block text-[10px] text-muted">{row.note}</span>
                          ) : null}
                        </td>
                        <td className="px-2.5 py-2 text-ink">
                          {row.patientName ?? '—'}
                          {row.patientId ? <span className="block font-mono text-[10px] text-muted">{row.patientId}</span> : null}
                        </td>
                        <td className="px-2.5 py-2 text-muted">{row.unit ?? '—'}</td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-ok-ink">{row.inQty ? row.inQty : '—'}</td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-danger-ink">{row.outQty ? row.outQty : '—'}</td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-ink">{row.remainingStock === null ? '∞' : row.remainingStock}</td>
                        <td className="px-2.5 py-2 text-muted">{row.batchNo ?? '—'}</td>
                        <td className="px-2.5 py-2 text-muted">{row.staffName ?? row.staffId ?? '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Drawer>

      <Drawer
        open={globalHistoryOpen}
        onClose={() => setGlobalHistoryOpen(false)}
        eyebrow={t('stock.history')}
        title={t('stock.globalHistory')}
        widthClass="sm:w-[760px]"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setGlobalHistoryOpen(false)}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              {t('common.close')}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[12px] text-muted">{t('stock.globalHistoryDesc')}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search
                size={14}
                strokeWidth={1.7}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                value={historyQuery}
                onChange={(event) => setHistoryQuery(event.target.value)}
                placeholder={t('stock.globalHistorySearch')}
                aria-label={t('stock.globalHistorySearch')}
                className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </div>
            <div className="w-full sm:w-[160px]">
              <Select
                value={historyType}
                ariaLabel={t('stock.filterType')}
                size="xs"
                options={[
                  { value: 'all', label: t('stock.filterAll') },
                  { value: 'in', label: t('stock.filterIn') },
                  { value: 'out', label: t('stock.filterOut') },
                ]}
                onChange={(value) => setHistoryType(value as 'all' | 'in' | 'out')}
              />
            </div>
          </div>
          <div className="scroll-slim overflow-x-auto rounded-sm border border-border">
            <table className="w-full min-w-[640px] border-collapse text-left text-[11.5px]">
              <thead>
                <tr className="border-b border-border bg-surface-alt text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <th className="px-2.5 py-2">{t('stock.colDate')}</th>
                  <th className="px-2.5 py-2">{t('stock.colDrug')}</th>
                  <th className="px-2.5 py-2">{t('stock.colUnit')}</th>
                  <th className="px-2.5 py-2 text-right">{t('stock.colIn')}</th>
                  <th className="px-2.5 py-2 text-right">{t('stock.colOut')}</th>
                  <th className="px-2.5 py-2 text-right">{t('stock.colRemaining')}</th>
                  <th className="px-2.5 py-2">{t('stock.colPatient')}</th>
                  <th className="px-2.5 py-2">{t('stock.colNote')}</th>
                </tr>
              </thead>
              <tbody>
                {globalHistoryRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-[11.5px] text-muted">
                      {t('stock.historyEmpty')}
                    </td>
                  </tr>
                ) : (
                  globalHistoryRows.map((row) => (
                    <tr key={row.id} className="border-b border-border last:border-b-0">
                      <td className="px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-muted">
                        {formatDmy(row.date.slice(0, 10))}
                      </td>
                      <td className="px-2.5 py-2 text-ink">{row.medicineName}</td>
                      <td className="px-2.5 py-2 text-muted">{row.unit ?? '—'}</td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-ok-ink">
                        {row.inQty ? row.inQty : '—'}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-danger-ink">
                        {row.outQty ? row.outQty : '—'}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-ink">
                        {row.remainingStock === null ? '∞' : row.remainingStock}
                      </td>
                      <td className="px-2.5 py-2 text-ink">{row.patientName ?? '—'}</td>
                      <td className="px-2.5 py-2 text-muted">{row.note ?? row.referenceId ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Drawer>

      <ToastHost />
    </div>
  );
}
