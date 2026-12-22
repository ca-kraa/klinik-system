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
import { useI18n } from '../../../lib/i18n';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  STOCK_THRESHOLD,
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

interface StockEdit {
  original: string;
  name: string;
  code: string;
  price: string;
  count: string;
  unit: string;
}

interface DrugDraft {
  name: string;
  code: string;
  route: DrugRoute;
  dosage: string;
  price: string;
  count: string;
  unit: string;
}

const ROUTE_OPTIONS: { value: DrugRoute; label: string }[] = [
  { value: 'oral', label: 'Oral (Etiket Putih)' },
  { value: 'topical', label: 'Topikal (Etiket Biru)' },
  { value: 'compounded', label: 'Racikan' },
  { value: 'skincare', label: 'Skincare' },
];

const stockDisplay = (count: number | null, unit: string) => {
  const status = stockStatusOf(count);
  if (status === 'unlimited') {
    return { text: '∞ (Tidak dibatasi)', badge: 'TERSEDIA', danger: false };
  }
  if (status === 'out') {
    return { text: `0 ${unit}`, badge: 'HABIS', danger: true };
  }
  if (status === 'low') {
    return { text: `${count} ${unit}`, badge: 'STOK RENDAH', danger: true };
  }
  return { text: `${count} ${unit}`, badge: 'TERSEDIA', danger: false };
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
  const { lang, t } = useI18n();

  const drugOf = (name: string) => catalog.find((drug) => drug.name === name);

  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);

  // Hook pagination harus dipanggil sebelum early return agar urutan hook stabil.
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
      setError('Pilih obat yang akan ditambah stoknya.');
      setInvalidField('pick');
      focusFirstInvalid();
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError('Jumlah stok harus lebih dari 0.');
      setInvalidField('amount');
      focusFirstInvalid();
      return;
    }
    if (selectedStock?.count === null) {
      setError(
        'Stok obat ini tidak dibatasi (∞). Ubah dulu menjadi stok terbatas lewat menu Edit.',
      );
      setInvalidField('pick');
      focusFirstInvalid();
      return;
    }
    const unit = selectedStock?.unit ?? 'unit';
    const applied = addStock(name, value, unit);
    if (!applied) {
      setError('Stok obat tidak dibatasi (∞) dan tidak bisa ditambah.');
      return;
    }
    pushToast(`Stok ${name} ditambah ${value} ${unit}.`);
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
      unit: item.unit,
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
      setEditError('Nama obat wajib diisi.');
      setEditInvalidField('name');
      focusFirstInvalid();
      return;
    }
    const duplicate = stock.some(
      (item) => item.name.toLowerCase() === name.toLowerCase() && item.name !== editing.original,
    );
    if (duplicate) {
      setEditError('Nama obat tersebut sudah ada di daftar stok.');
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
      setEditError('Harga obat wajib diisi.');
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
        setEditError('Jumlah stok harus berupa bilangan bulat 0 atau lebih.');
        return;
      }
      count = parsed;
    }
    saveStockEntry(editing.original, { name, code, price, count, unit: editing.unit });
    if (pick === editing.original) setPick(name);
    pushToast(`Data ${name} diperbarui.`);
    setEditing(null);
    setEditError('');
  };

  const openAdd = () => {
    setDraft({ name: '', code: nextMedicineCode(), route: 'oral', dosage: '', price: '0', count: '', unit: '' });
    setDraftError('');
    setDraftInvalidField(null);
  };

  const saveNewDrug = () => {
    if (!draft) return;
    const code = normalizeMedicineCode(draft.code);
    if (!draft.name.trim()) {
      setDraftError('Nama obat wajib diisi.');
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
      setDraftError('Harga obat wajib diisi.');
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
        setDraftError('Jumlah stok harus berupa bilangan bulat 0 atau lebih.');
        return;
      }
      count = parsed;
    }
    const result = addDrugEntry({
      name: draft.name,
      code,
      route: draft.route,
      dosage: draft.dosage,
      // Aturan pakai ditulis dokter pada resep, bukan saat menambah obat.
      application: '',
      price: Number(draft.price) || 0,
      // Stok awal opsional: kosong berarti stok tidak terbatas (null).
      count,
      unit: draft.unit,
    });
    if (!result.ok) {
      setDraftError(result.error ?? 'Obat gagal ditambahkan.');
      return;
    }
    pushToast(`Obat ${draft.name.trim()} ditambahkan ke katalog & stok.`);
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
            <Boxes size={12} strokeWidth={1.8} aria-hidden="true" /> Jenis obat
          </p>
          <p className="mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums text-ink">
            {stock.length}
          </p>
        </div>
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Total unit</p>
          <p className="mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums text-ink">
            {totalUnits}
          </p>
        </div>
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            <TriangleAlert size={12} strokeWidth={1.8} aria-hidden="true" /> Stok rendah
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
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Persediaan</p>
            <p className="mt-0.5 text-[13px] font-semibold text-ink">Daftar stok obat</p>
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
              setError('');
              setInvalidField(null);
              setStockOpen(true);
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <PackagePlus size={13} strokeWidth={1.8} aria-hidden="true" />
            Tambah Stok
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
            Tambah Obat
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
            Obat tidak ditemukan. Coba kata kunci lain.
          </p>
        ) : (
          <>
            <div className="scroll-slim hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th className="px-4 py-2.5 font-semibold">{t('stock.code')}</th>
                    <th className="px-4 py-2.5 font-semibold">Obat</th>
                    <th className="px-4 py-2.5 font-semibold">Etiket</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Harga</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Stok</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((item) => {
                    const drug = drugOf(item.name);
                    const view = stockDisplay(item.count, item.unit);
                    return (
                      <tr key={item.name} className="border-b border-border last:border-b-0 hover:bg-surface-alt">
                        <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                          {item.code ?? drug?.code ?? '—'}
                        </td>
                        <td className="px-4 py-2.5 text-[12px] text-ink">{item.name}</td>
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
                              aria-label={`Edit data ${item.name}`}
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
                            <button
                              type="button"
                              onClick={() => void exportKartuStok(item.name)}
                              disabled={pdfBusy}
                              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand disabled:opacity-60"
                            >
                              <Download size={11} strokeWidth={2} aria-hidden="true" /> PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteMedicine(item.name)}
                              aria-label={`Hapus ${item.name}`}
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
                const view = stockDisplay(item.count, item.unit);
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
                        aria-label={`Tambah stok ${item.name}`}
                        className="flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        <Plus size={11} strokeWidth={2} aria-hidden="true" />
                        Tambah
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryName(item.name)}
                        aria-label={`Riwayat ${item.name}`}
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
        title="Tambah stok obat"
        eyebrow="Persediaan"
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
            Pilih obat lalu masukkan jumlah masuk. Stok bertambah otomatis di checklist apoteker.
          </p>
          <label className="block" data-invalid={invalidField === 'pick' || undefined}>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Obat
            </span>
            <Select
              value={pick || null}
              ariaLabel="Pilih obat untuk tambah stok"
              placeholder="Pilih obat…"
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
              Obat ini berstok tidak terbatas (∞). Penambahan stok tidak berlaku; ubah dulu menjadi
              stok terbatas lewat menu Edit bila ingin melacaknya.
            </p>
          )}
          <label className="block" data-invalid={invalidField === 'amount' || undefined}>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Jumlah masuk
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
            Ambang minimum <span className="font-mono tabular-nums">{STOCK_THRESHOLD}</span> unit per
            item.
          </p>
        </div>
      </Drawer>

      <Drawer
        open={draft !== null}
        onClose={() => {
          setDraft(null);
          setDraftError('');
        }}
        title="Tambah obat baru"
        eyebrow="Katalog & persediaan"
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
              Batal
            </button>
            <button
              type="button"
              onClick={saveNewDrug}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              Simpan Obat
            </button>
          </div>
        }
      >
        {draft && (
          <div className="space-y-3">
            <label className="block" data-invalid={draftInvalidField === 'name' || undefined}>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Nama obat
              </span>
              <input
                value={draft.name}
                onChange={(event) => {
                  setDraft({ ...draft, name: event.target.value });
                  setDraftError('');
                  setDraftInvalidField(null);
                }}
                placeholder="cth. Azithromycin 500mg"
                aria-label="Nama obat baru"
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
                Golongan / etiket
              </span>
              <Select
                value={draft.route}
                ariaLabel="Golongan obat"
                options={ROUTE_OPTIONS}
                onChange={(value) => setDraft({ ...draft, route: value as DrugRoute })}
              />
            </label>
            <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Dosis
                </span>
                <input
                  value={draft.dosage}
                  onChange={(event) => setDraft({ ...draft, dosage: event.target.value })}
                  placeholder="2 × 1 tablet"
                  aria-label="Dosis obat"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Satuan
                </span>
                <input
                  value={draft.unit}
                  onChange={(event) => setDraft({ ...draft, unit: event.target.value })}
                  placeholder="tablet"
                  aria-label="Satuan obat"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Harga per unit
                </span>
                <input
                  value={draft.price ? new Intl.NumberFormat('id-ID').format(Number(draft.price)) : ''}
                  onChange={(event) => {
                    setDraft({ ...draft, price: event.target.value.replace(/\D/g, '') });
                    setDraftError('');
                    setDraftInvalidField(null);
                  }}
                  inputMode="numeric"
                  placeholder="0"
                  aria-label="Harga obat baru"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Stok awal <span className="font-normal normal-case tracking-normal text-muted">(opsional)</span>
                </span>
                <input
                  value={draft.count}
                  onChange={(event) => {
                    setDraft({ ...draft, count: event.target.value.replace(/\D/g, '') });
                    setDraftError('');
                  }}
                  inputMode="numeric"
                  placeholder="Kosongkan untuk stok tidak terbatas (∞)"
                  aria-label="Stok awal obat baru"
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
        title="Edit data obat"
        eyebrow="Persediaan"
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
                aria-label="Nama obat"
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
              <input
                value={editing.price ? new Intl.NumberFormat('id-ID').format(Number(editing.price)) : ''}
                inputMode="numeric"
                onChange={(event) => {
                  setEditing({ ...editing, price: event.target.value.replace(/\D/g, '') });
                  setEditError('');
                  setEditInvalidField(null);
                }}
                inputMode="numeric"
                aria-label="Harga per unit"
                aria-invalid={editInvalidField === 'price'}
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Jumlah stok
                </span>
                <input
                  value={editing.count}
                  onChange={(event) => {
                    setEditing({ ...editing, count: event.target.value.replace(/\D/g, '') });
                    setEditError('');
                  }}
                  inputMode="numeric"
                  placeholder="Kosongkan untuk stok tidak terbatas (∞)"
                  aria-label="Jumlah stok"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Satuan
                </span>
                <input
                  value={editing.unit}
                  onChange={(event) => {
                    setEditing({ ...editing, unit: event.target.value });
                    setEditError('');
                  }}
                  aria-label="Satuan"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditing({ ...editing, count: '' });
                setEditError('');
              }}
              disabled={editing.count.trim() === ''}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50"
            >
              Set Tidak Terbatas (∞)
            </button>
            {editError && <p className="text-[11px] text-danger-ink">{editError}</p>}
            <p className="text-[10.5px] leading-relaxed text-muted">
              Kosongkan jumlah stok atau klik Set Tidak Terbatas (∞) untuk stok tanpa batas.
              Perubahan nama ikut dipakai resep yang sudah masuk. Ambang stok rendah tetap{' '}
              <span className="font-mono tabular-nums">{STOCK_THRESHOLD}</span> unit.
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
              <button
                type="button"
                onClick={() => void exportKartuStok(historyName)}
                disabled={pdfBusy}
                className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand disabled:opacity-60"
              >
                <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                {t('stock.exportKartuStok')}
              </button>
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
                      <td colSpan={8} className="px-3 py-6 text-center text-[11.5px] text-muted">
                        {t('stock.historyEmpty')}
                      </td>
                    </tr>
                  ) : (
                    historyRows.map((row) => (
                      <tr key={row.id} className="border-b border-border last:border-b-0">
                        <td className="px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-muted">{formatDmy(row.date.slice(0, 10))}</td>
                        <td className="px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-muted">{row.referenceId ?? row.note ?? '—'}</td>
                        <td className="px-2.5 py-2 text-ink">
                          {row.patientName ?? '—'}
                          {row.patientId ? <span className="block font-mono text-[10px] text-muted">{row.patientId}</span> : null}
                        </td>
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

      <ToastHost />
    </div>
  );
}
