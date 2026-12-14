import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '@nanostores/react';
import { AlertTriangle, Check, Eye, History, Lock, Plus, Printer, Save, Trash2, Upload, X } from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Drawer from '../../ui/react/Drawer';
import Modal from '../../ui/react/Modal';
import BodyMap, { describeBodyMap, BodyFigure } from './BodyMap';
import {
  $bookings,
  $catalog,
  $medicalRecords,
  $services,
  $sessionId,
} from '../../../stores/clinic';
import type { CurrentMedication, MedicalRecord, TherapyItem } from '../../../stores/clinic';
import { CLINIC, DOCTOR, type Booking, type PastVisit } from '../../../stores/seed';
import { buildDocumentHtml, printDocument } from '../../../lib/print';
import { buildVisitRecordBody } from '../../../lib/medicalRecordDoc';
import {
  clearDraft,
  draftKey,
  draftTimeLabel,
  readDraft,
  writeDraft,
  type DraftEnvelope,
} from '../../../lib/draft';
import { downloadMedicalRecordPdf, recordPdfFilename } from '../../../lib/medicalRecordPdf';
import { useI18n } from '../../../lib/i18n';
import { focusFirstInvalid } from '../../../lib/formFocus';
import AllergyEditor from '../AllergyEditor';
import { pushToast } from '../../ui/react/Toast';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const areaClass =
  'w-full rounded-sm border border-border bg-surface p-3 text-[13px] leading-relaxed text-ink placeholder:text-muted/70 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const smallInput =
  'h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted/70 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const TABS = [
  { id: 'section-b', label: 'Anamnesis & Fisik' },
  { id: 'section-d', label: 'Dermatologi' },
  { id: 'section-e', label: 'Venereologi / Estetika' },
  { id: 'section-g', label: 'Diagnosis & Terapi' },
];

const ICD10: { code: string; label: string }[] = [
  { code: 'L70.0', label: 'Acne vulgaris' },
  { code: 'L70.9', label: 'Acne, unspecified' },
  { code: 'L20.9', label: 'Atopic dermatitis, unspecified' },
  { code: 'L23.9', label: 'Allergic contact dermatitis, unspecified cause' },
  { code: 'L30.9', label: 'Dermatitis, unspecified' },
  { code: 'L40.9', label: 'Psoriasis, unspecified' },
  { code: 'L43.9', label: 'Lichen planus, unspecified' },
  { code: 'L50.9', label: 'Urticaria, unspecified' },
  { code: 'L51.9', label: 'Erythema multiforme, unspecified' },
  { code: 'L60.9', label: 'Nail disorder, unspecified' },
  { code: 'L63.9', label: 'Alopecia areata, unspecified' },
  { code: 'L81.9', label: 'Disorder of pigmentation, unspecified' },
  { code: 'L90.9', label: 'Atrophic disorder of skin, unspecified' },
  { code: 'L98.9', label: 'Disorder of skin and subcutaneous tissue, unspecified' },
  { code: 'B35.9', label: 'Dermatophytosis, unspecified' },
  { code: 'B36.9', label: 'Superficial mycosis, unspecified' },
  { code: 'B37.9', label: 'Candidiasis, unspecified' },
  { code: 'A63.0', label: 'Anogenital warts' },
  { code: 'A56.0', label: 'Chlamydial infection of lower genitourinary tract' },
  { code: 'A59.9', label: 'Trichomoniasis, unspecified' },
  { code: 'A54.9', label: 'Gonococcal infection, unspecified' },
  { code: 'A53.9', label: 'Syphilis, unspecified' },
  { code: 'C44.9', label: 'Malignant neoplasm of skin, unspecified' },
  { code: 'D22.9', label: 'Melanocytic naevus, unspecified' },
  { code: 'D23.9', label: 'Other benign neoplasm of skin, unspecified' },
  { code: 'Q82.5', label: 'Congenital non-neoplastic naevus' },
  { code: 'R23.8', label: 'Other skin changes' },
  { code: 'T78.4', label: 'Allergy, unspecified' },
];

function Section({
  id,
  letter,
  title,
  hint,
  children,
  collapsible = false,
  open = true,
  onOpenChange,
}: {
  id?: string;
  letter: string;
  title: string;
  hint?: string;
  children: ReactNode;
  collapsible?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-16 rounded-md border border-border bg-surface p-4 shadow-hairline"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-sand font-mono text-[11px] font-semibold text-sand-ink"
            aria-hidden="true"
          >
            {letter}
          </span>
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
            {hint && <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{hint}</p>}
          </div>
        </div>
        {collapsible && (
          <label className="flex cursor-pointer items-center gap-2 rounded-sm border border-border bg-surface-alt px-2.5 py-1.5 text-[11px] font-medium text-ink">
            <input
              type="checkbox"
              checked={open}
              onChange={(event) => onOpenChange?.(event.target.checked)}
              className="h-3.5 w-3.5 accent-brand"
            />
            Isi pemeriksaan ini
          </label>
        )}
      </div>
      {open && <div className="mt-3 space-y-3 border-t border-border pt-3">{children}</div>}
    </section>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-ink">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${inputClass} ${type === 'date' ? 'font-mono tabular-nums' : ''}`}
        placeholder={placeholder}
      />
    </label>
  );
}

function AreaField({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-ink">{label}</span>
      <textarea
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={areaClass}
        placeholder={placeholder}
      />
    </label>
  );
}

function ChipGroup({
  label,
  options,
  value,
  onChange,
  single = false,
}: {
  label: string;
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
  single?: boolean;
}) {
  const toggle = (option: string) => {
    if (single) {
      onChange(value.includes(option) ? [] : [option]);
      return;
    }
    onChange(value.includes(option) ? value.filter((item) => item !== option) : [...value, option]);
  };

  return (
    <div>
      <span className="mb-1.5 flex flex-wrap items-center gap-2 text-[12px] font-medium text-ink">
        {label}
        <span className="text-[10px] font-normal text-muted">
          {single ? 'Pilih satu' : 'Pilih semua yang sesuai'}
        </span>
      </span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = value.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(option)}
              className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-[11px] transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                active
                  ? 'border-brand bg-brand text-white'
                  : 'border-border bg-surface text-muted hover:bg-sand hover:text-ink'
              }`}
            >
              {!single && (
                <span
                  className={`flex h-3 w-3 shrink-0 items-center justify-center rounded-[3px] border ${
                    active ? 'border-white bg-white/15' : 'border-border bg-surface'
                  }`}
                  aria-hidden="true"
                >
                  {active && <Check size={9} strokeWidth={3.2} />}
                </span>
              )}
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Icd10Field({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<{ top: number; left: number; width: number; above: boolean } | null>(
    null,
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  // Popup dirender lewat portal dengan posisi fixed supaya tidak terpotong
  // kotak section atau area scroll drawer.
  const openList = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const above = spaceBelow < 230 && rect.top > 230;
    setMenu({
      top: above ? rect.top - 4 : rect.bottom + 4,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      width: rect.width,
      above,
    });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const matches = q
    ? ICD10.filter(
        (item) => item.code.toLowerCase().includes(q) || item.label.toLowerCase().includes(q),
      ).slice(0, 6)
    : ICD10.slice(0, 6);

  return (
    <div ref={rootRef} className="relative">
      <span className="mb-1.5 block text-[12px] font-medium text-ink">Kode ICD-10</span>
      <input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          onChange(event.target.value.toUpperCase());
          openList();
        }}
        onFocus={openList}
        onBlur={() => window.setTimeout(() => setOpen(false), 160)}
        placeholder="Cari kode atau diagnosis, mis. L70.0"
        aria-label="Kode ICD-10"
        className={`${inputClass} font-mono tabular-nums`}
      />
      {open &&
        menu &&
        typeof document !== 'undefined' &&
        createPortal(
        <ul
          ref={listRef}
          role="listbox"
          aria-label="Pilihan kode ICD-10"
          style={{
            position: 'fixed',
            top: menu.top,
            left: menu.left,
            width: menu.width,
            transform: menu.above ? 'translateY(-100%)' : undefined,
          }}
          className="scroll-slim z-[60] max-h-52 overflow-y-auto rounded-sm border border-border bg-surface py-1 shadow-hairline"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-[11px] text-muted">Tidak ada kode cocok.</li>
          ) : (
            matches.map((item) => (
              <li key={item.code}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onChange(item.code);
                    setQuery(item.code);
                    setOpen(false);
                  }}
                  className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-sand"
                >
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-brand">
                    {item.code}
                  </span>
                  <span className="truncate text-[11px] text-ink">{item.label}</span>
                </button>
              </li>
                        ))
          )}
        </ul>,
        document.body,
      )}
    </div>
  );


}

function SignaturePad({ value, onChange }: { value?: string; onChange: (value: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!value) return;
    const image = new Image();
    image.onload = () => context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.src = value;
  }, [value]);

  const pointOf = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const begin = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    drawing.current = true;
    const point = pointOf(event);
    context.beginPath();
    context.moveTo(point.x, point.y);
    context.lineWidth = 2;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = '#1F1D1A';
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    const point = pointOf(event);
    context.lineTo(point.x, point.y);
    context.stroke();
  };

  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const canvas = canvasRef.current;
    if (canvas) onChange(canvas.toDataURL('image/png'));
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    onChange('');
  };

  return (
    <div>
      <span className="mb-1.5 block text-[12px] font-medium text-ink">Tanda tangan dokter</span>
      <canvas
        ref={canvasRef}
        width={640}
        height={160}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
        aria-label="Kanvas tanda tangan dokter"
        className="h-32 w-full touch-none rounded-sm border border-border bg-surface"
      />
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <p className="text-[10px] leading-relaxed text-muted">
          Tanda tangan menggunakan mouse, trackpad, atau layar sentuh.
        </p>
        <button
          type="button"
          onClick={clear}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-muted hover:bg-sand hover:text-ink"
        >
          <X size={10} strokeWidth={2} aria-hidden="true" />
          Hapus Tanda Tangan
        </button>
      </div>
    </div>
  );
}

function printRows(rows: Array<[string, string | undefined]>): Array<[string, string]> {
  return rows
    .map(([label, value]) => [label, (value ?? '').trim()] as [string, string])
    .filter(([, value]) => value.length > 0);
}

function PrintTable({
  title,
  rows,
  children,
}: {
  title: string;
  rows?: Array<[string, string | undefined]>;
  children?: ReactNode;
}) {
  const visible = printRows(rows ?? []);
  if (visible.length === 0 && !children) return null;
  return (
    <table className="print-table mt-3 w-full border-collapse text-left text-[10px]">
      <thead>
        <tr>
          <th colSpan={2} className="border border-border px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em]">
            {title}
          </th>
        </tr>
      </thead>
      <tbody className="align-top">
        {visible.map(([label, value]) => (
          <tr key={label}>
            <th scope="row" className="print-label w-[38mm] border border-border px-2 py-1 font-medium">
              {label}
            </th>
            <td className="whitespace-pre-wrap border border-border px-2 py-1">{value}</td>
          </tr>
        ))}
        {children}
      </tbody>
    </table>
  );
}

interface VitalField {
  label: string;
  value?: string;
}

/** Tanda vital di pratinjau cetak: 2 kolom x 4 baris agar tidak menyisakan ruang kosong. */
function PrintVitalGrid({ title, fields }: { title: string; fields: VitalField[] }) {
  const rows: VitalField[][] = [];
  for (let index = 0; index < fields.length; index += 2) {
    rows.push(fields.slice(index, index + 2));
  }
  return (
    <table className="print-table mt-3 w-full border-collapse text-left text-[10px]">
      <thead>
        <tr>
          <th colSpan={4} className="border border-border px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em]">
            {title}
          </th>
        </tr>
      </thead>
      <tbody className="align-top">
        {rows.map(([left, right], index) => (
          <tr key={index}>
            <th scope="row" className="print-label w-[30mm] border border-border px-2 py-1 font-medium">
              {left.label}
            </th>
            <td className="whitespace-pre-wrap border border-border px-2 py-1">
              {left.value?.trim() || '—'}
            </td>
            <th scope="row" className="print-label w-[30mm] border border-border px-2 py-1 font-medium">
              {right?.label ?? ''}
            </th>
            <td className="whitespace-pre-wrap border border-border px-2 py-1">
              {right?.value?.trim() || (right ? '—' : '')}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  record: MedicalRecord;
  onSave: (record: MedicalRecord) => void;
  /** Sinkronisasi langsung baris obat ke Resep Elektronik. */
  onTherapyChange?: (items: TherapyItem[]) => void;
}

const AUTOSAVE_DEBOUNCE_MS = 2000;
const AUTOSAVE_INTERVAL_MS = 10_000;

export default function MedicalRecordDrawer({ open, onClose, booking, record, onSave, onTherapyChange }: Props) {
  const [draft, setDraft] = useState<MedicalRecord>(record);
  const [venerealOpen, setVenerealOpen] = useState(false);
  const [aestheticOpen, setAestheticOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(TABS[0].id);
  const [photos, setPhotos] = useState<{ name: string; url?: string }[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [pendingDraft, setPendingDraft] = useState<DraftEnvelope<MedicalRecord> | null>(null);
  const [signOpen, setSignOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [missingDiagnosis, setMissingDiagnosis] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const latestDraft = useRef<MedicalRecord>(draft);
  const dirty = useRef(false);
  const sessionId = useStore($sessionId);
  const { t } = useI18n();
  const catalog = useStore($catalog);
  const services = useStore($services);
  const bookings = useStore($bookings);
  const medicalRecords = useStore($medicalRecords);
  const draftKeyOfVisit = draftKey({ sessionId, bookingCode: booking.code, rm: booking.rm });

  useEffect(() => {
    if (!open) return;
    setDraft(record);
    setVenerealOpen(false);
    setAestheticOpen(false);
    setActiveTab(TABS[0].id);
    setHistoryOpen(false);
    setPhotos((record.clinicalPhotos ?? []).map((name) => ({ name })));
    setSavedAt(null);
    setSignOpen(false);
    setMissingDiagnosis(false);
    setOpenedAt(Date.now());
    dirty.current = false;
    latestDraft.current = record;
    // Draft hanya ditawarkan bila isinya berbeda dari rekam medis tersimpan,
    // supaya tidak memunculkan prompt kosong setiap membuka formulir.
    const stored = readDraft<MedicalRecord>(draftKeyOfVisit);
    setPendingDraft(
      stored && JSON.stringify(stored.data) !== JSON.stringify(record) ? stored : null,
    );
  }, [open, booking.code, draftKeyOfVisit]);

  // Autosave debounce: setiap perubahan isian disimpan beberapa detik kemudian.
  useEffect(() => {
    if (!open || pendingDraft) return;
    latestDraft.current = draft;
    if (!dirty.current) return;
    const timer = window.setTimeout(() => {
      if (!dirty.current) return;
      const stamp = writeDraft(draftKeyOfVisit, latestDraft.current);
      if (stamp === null) return;
      dirty.current = false;
      setSavedAt(stamp);
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, open, pendingDraft, draftKeyOfVisit]);

  // Cadangan periodik bila pengguna terus mengetik tanpa jeda: draft tetap
  // tersimpan walau tab tertutup mendadak atau daya listrik putus.
  useEffect(() => {
    if (!open || pendingDraft) return;
    const timer = window.setInterval(() => {
      if (!dirty.current) return;
      const stamp = writeDraft(draftKeyOfVisit, latestDraft.current);
      if (stamp === null) return;
      dirty.current = false;
      setSavedAt(stamp);
    }, AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [open, pendingDraft, draftKeyOfVisit]);

  const restoreDraft = () => {
    if (!pendingDraft) return;
    setDraft(pendingDraft.data);
    latestDraft.current = pendingDraft.data;
    setPhotos((pendingDraft.data.clinicalPhotos ?? []).map((name) => ({ name })));
    setSavedAt(pendingDraft.savedAt);
    setPendingDraft(null);
    dirty.current = false;
    pushToast(t('rm.draftRestored'), 'info');
  };

  const discardDraft = () => {
    clearDraft(draftKeyOfVisit);
    setPendingDraft(null);
    setSavedAt(null);
    dirty.current = false;
    pushToast(t('rm.draftDiscarded'), 'info');
  };

  const saveRecord = () => {
    if (!draft.diagnosisType) {
      pushToast(t('rm.diagnosisRequired'), 'warning');
      setActiveTab('section-g');
      setMissingDiagnosis(true);
      focusFirstInvalid();
      return;
    }
    // Tanda tangan selalu diminta saat menyimpan, bukan di dalam formulir.
    // Rekam medis baru tersimpan setelah dokter menggambar dan mengonfirmasi.
    setSignOpen(true);
  };

  const commitSave = (recordToSave: MedicalRecord = draft) => {
    clearDraft(draftKeyOfVisit);
    dirty.current = false;
    setSavedAt(null);
    setSignOpen(false);
    onSave({
      ...recordToSave,
      signatureBy: $sessionId.get() ?? recordToSave.signatureBy,
      signatureAt: new Date().toISOString(),
    });
  };

  const visitHistory: PastVisit[] = Array.from(
    new Map(
      bookings
        .filter((item) => item.rm && item.rm === booking.rm)
        .flatMap((item) => item.history ?? [])
        .filter((visit) => visit.code !== booking.code)
        .map((visit) => [visit.code ?? `${visit.date}-${visit.diagnosis}`, visit] as const),
    ).values(),
  );

  const set = <K extends keyof MedicalRecord>(key: K, value: MedicalRecord[K]) => {
    dirty.current = true;
    if (key === 'diagnosisType') setMissingDiagnosis(false);
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const medications: CurrentMedication[] = draft.currentMedications ?? [];
  const setMedications = (next: CurrentMedication[]) => set('currentMedications', next);
  const updateMedication = (index: number, key: keyof CurrentMedication, value: string) =>
    setMedications(
      medications.map((medication, itemIndex) =>
        itemIndex === index ? { ...medication, [key]: value } : medication,
      ),
    );
  const addMedication = () =>
    setMedications([...medications, { name: '', dose: '', frequency: '', notes: '' }]);
  const removeMedication = (index: number) =>
    setMedications(medications.filter((_, itemIndex) => itemIndex !== index));

  const therapyItems: TherapyItem[] = draft.therapyItems ?? [];
  const setTherapyItems = (next: TherapyItem[]) => {
    set('therapyItems', next);
    onTherapyChange?.(next);
  };
  const updateTherapy = (index: number, patch: Partial<TherapyItem>) =>
    setTherapyItems(
      therapyItems.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    );
  const addTherapy = () =>
    setTherapyItems([
      ...therapyItems,
      {
        id: `th-${Date.now()}-${therapyItems.length}`,
        kind: 'Obat',
        name: '',
        qty: 1,
        instruction: '',
      },
    ]);
  const removeTherapy = (index: number) =>
    setTherapyItems(therapyItems.filter((_, itemIndex) => itemIndex !== index));

  const addPhotos = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const next = Array.from(files).map((file) => ({
      name: file.name,
      url: URL.createObjectURL(file),
    }));
    setPhotos((current) => [...current, ...next]);
    set('clinicalPhotos', [...(draft.clinicalPhotos ?? []), ...next.map((photo) => photo.name)]);
  };

  const removePhoto = (index: number) => {
    const photo = photos[index];
    setPhotos((current) => current.filter((_, itemIndex) => itemIndex !== index));
    set(
      'clinicalPhotos',
      (draft.clinicalPhotos ?? []).filter((name) => name !== photo?.name),
    );
  };

  const medicationLines = medications
    .map((medication) =>
      [medication.name.trim(), medication.dose.trim(), medication.frequency.trim(), medication.notes?.trim()]
        .filter(Boolean)
        .join(' — '),
    )
    .filter(Boolean);
  const medsText = [...medicationLines, draft.currentMeds.trim()].filter(Boolean).join('; ');

  const therapyText = therapyItems
    .map((item) =>
      [item.kind, item.name.trim(), item.qty > 0 ? `x${item.qty}` : '', item.instruction.trim()]
        .filter(Boolean)
        .join(' · '),
    )
    .filter(Boolean)
    .join('\n');

  const recordDate = booking.date
    ? new Date(`${booking.date}T00:00:00`).toLocaleDateString('id-ID', { dateStyle: 'long' })
    : new Date().toLocaleDateString('id-ID', { dateStyle: 'long' });
  const bodyMapText = describeBodyMap(draft.bodyMap);

  const jumpTo = (id: string) => {
    setActiveTab(id);
    if (id === 'section-e') {
      setVenerealOpen(true);
      setAestheticOpen(true);
    }
    window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  // Sumber dokumen yang sama untuk pratinjau PDF dan cetak: template rekam
  // medis klinis, bukan salinan DOM formulir.
  const clinicalBody = (): string =>
    buildVisitRecordBody(
      booking,
      {
        date: recordDate,
        diagnosis: draft.primaryDiagnosis,
        note: draft.therapy,
        code: booking.code,
      },
      draft,
    );

  // Cetak: jendela popup baru, menutup sendiri setelah dialog cetak selesai.
  const printRecord = () => {
    // Jangan tutup drawer setelah mencetak: pengguna mungkin ingin lanjut
    // melihat atau menyimpan rekam medis.
    const ok = printDocument(
      `${booking.name} - Rekam Medis`,
      clinicalBody(),
      '',
      () => {},
    );
    pushToast(
      ok
        ? 'Rekam medis dikirim ke dialog cetak. Jendela cetak menutup otomatis setelah selesai.'
        : 'Izinkan pop-up di browser ini untuk mencetak rekam medis.',
      ok ? 'success' : 'warning',
    );
  };

  // Lihat: render dokumen HTML yang sama dengan cetak di dalam aplikasi,
  // tanpa dialog cetak dan tanpa konversi PDF.
  const viewRecord = () => {
    setViewOpen(true);
  };

  const downloadRecordPdf = async () => {
    pushToast('Menyiapkan PDF rekam medis…', 'info');
    const result = await downloadMedicalRecordPdf(
      booking,
      {
        date: recordDate,
        diagnosis: draft.primaryDiagnosis,
        note: draft.therapy,
        code: booking.code,
      },
      draft,
      recordPdfFilename(booking.rm ?? booking.code, booking.name),
      {
        footer: booking.rm ? `RM ${booking.rm}` : undefined,
        footerNote: 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
      },
    );
    pushToast(
      result === 'downloaded' ? t('rm.pdfDownloaded') : t('rm.pdfFailed'),
      result === 'failed' ? 'error' : 'success',
    );
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      eyebrow="Rekam medis rawat jalan"
      title="Formulir Rekam Medis"
      widthClass="sm:w-[680px]"
      bodyClass="bg-bg"
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            onClick={viewRecord}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Eye size={14} strokeWidth={1.7} aria-hidden="true" />
            Lihat
          </button>
          <button
            type="button"
            onClick={printRecord}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Printer size={14} strokeWidth={1.7} aria-hidden="true" />
            Cetak
          </button>
          <button
            type="button"
            onClick={saveRecord}
            className="h-10 flex-1 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            Simpan Rekam Medis
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <nav
          aria-label="Breadcrumb"
          className="flex min-h-8 flex-wrap items-center gap-1.5 py-1 text-[11px] leading-relaxed text-muted"
        >
          <span>Rekam Medis</span>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-ink">{booking.name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{booking.code}</span>
          <span
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-brand"
            title={t('rm.readonlyNote')}
          >
            <Lock size={9} strokeWidth={2} aria-hidden="true" />
            {t('rm.readonly')}
          </span>
        </nav>

        {pendingDraft && (
          <div className="anim-fade-up flex flex-wrap items-center gap-x-3 gap-y-2 rounded-sm border border-brand/40 bg-sand px-3 py-2.5">
            <AlertTriangle size={14} strokeWidth={1.9} className="shrink-0 text-sand-ink" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-medium text-sand-ink">{t('rm.draftFound')}</p>
              <p className="text-[10px] leading-relaxed text-sand-ink">
                {t('rm.draftSavedAt', { time: draftTimeLabel(pendingDraft.savedAt) })}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={discardDraft}
                className="inline-flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand"
              >
                <Trash2 size={12} strokeWidth={1.8} aria-hidden="true" />
                {t('rm.draftDiscard')}
              </button>
              <button
                type="button"
                onClick={restoreDraft}
                className="inline-flex h-8 items-center gap-1 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand"
              >
                <Check size={12} strokeWidth={2} aria-hidden="true" />
                {t('rm.draftRestore')}
              </button>
            </div>
          </div>
        )}
        <div className="sticky -top-5 z-20 -mx-6 -mt-5 border-b border-border bg-bg px-6 py-2">
          <div
            className="scroll-slim flex min-w-0 gap-1 overflow-x-auto"
            role="tablist"
            aria-label="Bagian rekam medis"
          >
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => jumpTo(tab.id)}
                className={`shrink-0 rounded-sm border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-brand ${
                  activeTab === tab.id
                    ? 'border-brand bg-brand text-white'
                    : 'border-border bg-surface text-muted hover:bg-sand hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1 text-[10px] text-muted"
            aria-live="polite"
            title={t('rm.draftTooltip')}
          >
            <Save size={10} strokeWidth={1.9} aria-hidden="true" />
            {savedAt
              ? t('rm.draftSaved', { time: draftTimeLabel(savedAt) })
              : openedAt
                ? t('rm.draftIdleAt', { time: draftTimeLabel(openedAt) })
                : t('rm.draftIdle')}
          </span>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <History size={12} strokeWidth={1.8} aria-hidden="true" /> Riwayat
          </button>
        </div>

        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="text-[13px] font-semibold text-ink">{booking.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted">
            <span>{booking.rm ?? 'Tanpa RM'}</span>
            <span aria-hidden="true">·</span>
            <span>{booking.code}</span>
            <span aria-hidden="true">·</span>
            <span>{booking.time}</span>
          </p>
          <p className="mt-1 text-[11px] text-muted">
            Rekam medis ini hanya dapat dibuka oleh dokter dan Super Admin.
          </p>
          {draft.allergies.trim() !== '' && (
            <p className="mt-2 flex items-start gap-1.5 rounded-sm bg-danger-bg px-2.5 py-2 text-[11px] leading-relaxed text-danger-ink">
              <AlertTriangle size={12} strokeWidth={1.9} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold">Alergi:</span> {draft.allergies}
              </span>
            </p>
          )}
        </div>

        <Section id="section-b" letter="B" title="Anamnesis">
          <AreaField
            label="Keluhan utama"
            value={draft.chiefComplaint}
            onChange={(value) => set('chiefComplaint', value)}
            rows={2}
            placeholder="Keluhan yang paling mengganggu pasien"
          />
          <AreaField
            label="Riwayat penyakit sekarang"
            value={draft.presentIllness}
            onChange={(value) => set('presentIllness', value)}
            rows={3}
            placeholder="Awitan, durasi, lokasi, perjalanan, gejala penyerta, terapi dan respons"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Riwayat penyakit dahulu"
              value={draft.pastHistory}
              onChange={(value) => set('pastHistory', value)}
            />
            <TextField
              label="Riwayat keluarga"
              value={draft.familyHistory}
              onChange={(value) => set('familyHistory', value)}
            />
          </div>
          <AllergyEditor
            label="Alergi (obat / makanan / bahan kontak)"
            value={draft.allergies
              .split(/[\n,]+/)
              .map((item) => item.trim())
              .filter(Boolean)}
            onChange={(next) => set('allergies', next.join('\n'))}
            hint="Setiap Enter menambah satu alergi, sama seperti di halaman dokter."
            placeholder="mis. Sulfa — ruam"
          />
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-ink">Obat yang sedang digunakan</span>
              <button
                type="button"
                onClick={addMedication}
                className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <Plus size={11} strokeWidth={2} aria-hidden="true" />
                Tambah Obat
              </button>
            </div>
            {medications.length === 0 ? (
              <p className="mt-1.5 rounded-sm border border-dashed border-border px-3 py-2 text-[11px] text-muted">
                Belum ada obat tercatat. Tekan “Tambah Obat” bila pasien sedang memakai obat.
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                <div className="hidden gap-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted sm:grid sm:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)_minmax(0,.8fr)_minmax(0,1fr)_28px]">
                  <span>Nama obat</span>
                  <span>Dosis</span>
                  <span>Frekuensi</span>
                  <span>Durasi / catatan</span>
                  <span aria-hidden="true" />
                </div>
                {medications.map((medication, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)_minmax(0,.8fr)_minmax(0,1fr)_28px] sm:items-start"
                  >
                    <input
                      value={medication.name}
                      onChange={(event) => updateMedication(index, 'name', event.target.value)}
                      placeholder="Nama obat"
                      aria-label={`Nama obat ${index + 1}`}
                      className={smallInput}
                    />
                    <input
                      value={medication.dose}
                      onChange={(event) => updateMedication(index, 'dose', event.target.value)}
                      placeholder="Dosis"
                      aria-label={`Dosis obat ${index + 1}`}
                      className={smallInput}
                    />
                    <input
                      value={medication.frequency}
                      onChange={(event) => updateMedication(index, 'frequency', event.target.value)}
                      placeholder="Frekuensi"
                      aria-label={`Frekuensi obat ${index + 1}`}
                      className={smallInput}
                    />
                    <input
                      value={medication.notes ?? ''}
                      onChange={(event) => updateMedication(index, 'notes', event.target.value)}
                      placeholder="mis. 2 minggu"
                      aria-label={`Durasi atau catatan obat ${index + 1}`}
                      className={smallInput}
                    />
                    <button
                      type="button"
                      onClick={() => removeMedication(index)}
                      aria-label={`Hapus obat ${index + 1}`}
                      className="flex h-9 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-danger-bg hover:text-danger-ink"
                    >
                      <Trash2 size={12} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {draft.currentMeds.trim() !== '' && (
              <p className="mt-1.5 text-[10px] leading-relaxed text-muted">
                Catatan obat lama: {draft.currentMeds}
              </p>
            )}
          </div>
        </Section>

        <Section id="section-c" letter="C" title="Pemeriksaan fisik umum">
          <div className="grid gap-3 sm:grid-cols-2">
            <ChipGroup
              label="Keadaan umum"
              options={['Baik', 'Sedang', 'Lemah']}
              value={draft.generalCondition ? [draft.generalCondition] : []}
              onChange={(next) => set('generalCondition', (next[0] as MedicalRecord['generalCondition']) ?? '')}
              single
            />
            <ChipGroup
              label="Kesadaran"
              options={['Compos mentis', 'Lainnya']}
              value={draft.consciousness ? [draft.consciousness] : []}
              onChange={(next) => set('consciousness', (next[0] as MedicalRecord['consciousness']) ?? '')}
              single
            />
          </div>
          {draft.consciousness === 'Lainnya' && (
            <TextField
              label="Keterangan kesadaran"
              value={draft.consciousnessNote}
              onChange={(value) => set('consciousnessNote', value)}
              placeholder="mis. somnolen, apatis"
            />
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label="TD (mmHg)" value={draft.bloodPressure} onChange={(value) => set('bloodPressure', value)} placeholder="120/80" />
            <TextField label="Nadi (x/menit)" value={draft.pulse} onChange={(value) => set('pulse', value)} placeholder="80" />
            <TextField label="Suhu (°C)" value={draft.temperature} onChange={(value) => set('temperature', value)} placeholder="36.8" />
            <TextField label="RR (x/menit)" value={draft.respiratoryRate} onChange={(value) => set('respiratoryRate', value)} placeholder="18" />
            <TextField label="BB (kg)" value={draft.weight} onChange={(value) => set('weight', value)} placeholder="60" />
            <TextField label="TB (cm)" value={draft.height} onChange={(value) => set('height', value)} placeholder="165" />
          </div>
          <AreaField
            label="Catatan pemeriksaan umum"
            value={draft.generalNotes}
            onChange={(value) => set('generalNotes', value)}
            rows={2}
          />
        </Section>

        <Section id="section-d" letter="D" title="Pemeriksaan dermatologi — kulit dan adneksa">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Lokasi lesi" value={draft.lesionLocation} onChange={(value) => set('lesionLocation', value)} />
            <TextField
              label="Jumlah / distribusi"
              value={draft.lesionDistribution}
              onChange={(value) => set('lesionDistribution', value)}
            />
            <TextField
              label="Morfologi lesi"
              value={draft.lesionMorphology}
              onChange={(value) => set('lesionMorphology', value)}
              placeholder="makula, papul, plak, vesikel"
            />
            <TextField
              label="Ukuran / warna / karakter"
              value={draft.lesionCharacter}
              onChange={(value) => set('lesionCharacter', value)}
            />
          </div>
          <AreaField
            label="Deskripsi klinis / temuan penting"
            value={draft.skinDescription}
            onChange={(value) => set('skinDescription', value)}
            rows={3}
          />
          <ChipGroup
            label="Adneksa"
            options={['Rambut', 'Kuku', 'Mukosa', 'Kelenjar', 'Tidak diperiksa']}
            value={draft.adnexa}
            onChange={(next) => set('adnexa', next)}
          />
          <ChipGroup
            label="Penunjang bila perlu"
            options={['KOH', 'Tzanck', 'Dermoskopi', "Wood's lamp", 'Biopsi', 'Lainnya']}
            value={draft.dermSupport}
            onChange={(next) => set('dermSupport', next)}
          />
          <div>
            <span className="mb-1.5 block text-[12px] font-medium text-ink">Peta lokasi lesi</span>
            <BodyMap value={draft.bodyMap} onChange={(next) => set('bodyMap', next)} />
          </div>
        </Section>

        <Section
          id="section-e"
          letter="E"
          title="Pemeriksaan venereologi"
          hint="Opsional. Buka bila relevan dengan keluhan pasien."
          collapsible
          open={venerealOpen}
          onOpenChange={setVenerealOpen}
        >
          <AreaField
            label="Keluhan / riwayat seksual relevan secara klinis / riwayat IMS"
            value={draft.veneralHistory}
            onChange={(value) => set('veneralHistory', value)}
            rows={3}
          />
          <ChipGroup
            label="Keluhan"
            options={['Disuria', 'Sekret uretra', 'Keputihan', 'Ulkus', 'Vesikel', 'Pruritus', 'Nyeri', 'Lainnya']}
            value={draft.veneralSymptoms}
            onChange={(next) => set('veneralSymptoms', next)}
          />
          <AreaField
            label="Pemeriksaan genital / perianal / area terkait"
            value={draft.genitalExam}
            onChange={(value) => set('genitalExam', value)}
            rows={3}
            placeholder="Lokasi dan deskripsi"
          />
          <ChipGroup
            label="Penunjang bila perlu"
            options={[
              'Gram',
              'Mikroskopis sekret',
              'NAAT/PCR',
              'VDRL/RPR',
              'TPHA/TPPA',
              'HIV',
              'HBsAg',
              'Anti-HCV',
              'Kultur',
            ]}
            value={draft.veneralSupport}
            onChange={(next) => set('veneralSupport', next)}
          />
          <AreaField
            label="Hasil / interpretasi / konseling"
            value={draft.veneralResult}
            onChange={(value) => set('veneralResult', value)}
            rows={3}
          />
        </Section>

        <Section
          letter="F"
          title="Pemeriksaan estetika"
          hint="Opsional. Buka bila kunjungan berkaitan dengan estetika."
          collapsible
          open={aestheticOpen}
          onOpenChange={setAestheticOpen}
        >
          <AreaField
            label="Keluhan dan tujuan / ekspektasi pasien"
            value={draft.aestheticGoals}
            onChange={(value) => set('aestheticGoals', value)}
            rows={2}
          />
          <ChipGroup
            label="Jenis kulit"
            options={['Normal', 'Berminyak', 'Kering', 'Kombinasi', 'Sensitif']}
            value={draft.skinType ? [draft.skinType] : []}
            onChange={(next) => set('skinType', (next[0] as MedicalRecord['skinType']) ?? '')}
            single
          />
          <ChipGroup
            label="Temuan"
            options={['Acne/skar', 'Melasma', 'PIH/PIE', 'Photoaging', 'Kerutan', 'Pori', 'Laxity', 'Rambut', 'Lainnya']}
            value={draft.aestheticFindings}
            onChange={(next) => set('aestheticFindings', next)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <ChipGroup
              label="Fitzpatrick"
              options={['I', 'II', 'III', 'IV', 'V', 'VI']}
              value={draft.fitzpatrick ? [draft.fitzpatrick] : []}
              onChange={(next) => set('fitzpatrick', (next[0] as MedicalRecord['fitzpatrick']) ?? '')}
              single
            />
            <TextField
              label="Skor / derajat bila digunakan"
              value={draft.aestheticScore}
              onChange={(value) => set('aestheticScore', value)}
            />
            <TextField
              label="Riwayat tindakan estetika"
              value={draft.aestheticHistory}
              onChange={(value) => set('aestheticHistory', value)}
            />
            <ChipGroup
              label="Foto klinis"
              options={['Ada', 'Tidak']}
              value={draft.clinicalPhoto ? [draft.clinicalPhoto] : []}
              onChange={(next) => {
                const value = (next[0] as MedicalRecord['clinicalPhoto']) ?? '';
                set('clinicalPhoto', value);
                if (value !== 'Ada') {
                  setPhotos([]);
                  set('clinicalPhotos', []);
                }
              }}
              single
            />
          </div>

          {draft.clinicalPhoto === 'Ada' && (
            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-ink">
                Upload foto klinis (bisa beberapa sekaligus)
              </span>
              <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-surface-alt px-4 py-6 text-center hover:bg-sand/50">
                <Upload size={18} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                <span className="text-[12px] font-medium text-ink">Tarik foto atau klik untuk memilih</span>
                <span className="text-[10px] text-muted">
                  Format gambar, bisa multiple untuk before-after atau sudut berbeda.
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(event) => {
                    addPhotos(event.target.files);
                    event.target.value = '';
                  }}
                />
              </label>

              {photos.length > 0 && (
                <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {photos.map((photo, index) => (
                    <li key={`${photo.name}-${index}`} className="overflow-hidden rounded-sm border border-border bg-surface">
                      <div className="flex h-20 items-center justify-center bg-surface-alt">
                        {photo.url ? (
                          <img src={photo.url} alt={photo.name} className="h-full w-full object-cover" />
                        ) : (
                          <span className="text-[10px] text-muted">Tersimpan di rekam medis</span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                        <span className="truncate text-[10px] text-muted">{photo.name}</span>
                        <button
                          type="button"
                          onClick={() => removePhoto(index)}
                          aria-label={`Hapus foto ${photo.name}`}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-danger-bg hover:text-danger-ink"
                        >
                          <X size={10} strokeWidth={2} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <AreaField
            label="Temuan / penilaian dan area yang akan ditangani"
            value={draft.aestheticAssessment}
            onChange={(value) => set('aestheticAssessment', value)}
            rows={3}
          />
          <AreaField
            label="Rencana tindakan estetika"
            value={draft.aestheticPlan}
            onChange={(value) => set('aestheticPlan', value)}
            rows={3}
            placeholder="Jenis, area, parameter/produk bila relevan"
          />
        </Section>

        <Section id="section-g" letter="G" title="Diagnosis">
          <TextField
            label="Diagnosis utama"
            value={draft.primaryDiagnosis}
            onChange={(value) => set('primaryDiagnosis', value)}
          />
          <TextField
            label="Diagnosis tambahan / diagnosis banding"
            value={draft.secondaryDiagnosis}
            onChange={(value) => set('secondaryDiagnosis', value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Icd10Field value={draft.icd10} onChange={(value) => set('icd10', value)} />
            <div data-invalid={missingDiagnosis || undefined}>
              <ChipGroup
                label="Diagnosis kerja / final"
                options={['Kerja', 'Final']}
                value={draft.diagnosisType ? [draft.diagnosisType] : []}
                onChange={(next) => set('diagnosisType', (next[0] as MedicalRecord['diagnosisType']) ?? '')}
                single
              />
              {missingDiagnosis && (
                <p role="alert" className="mt-1 text-[11px] text-danger-ink">
                  {t('rm.diagnosisRequired')}
                </p>
              )}
            </div>
          </div>
        </Section>

        <Section letter="H" title="Pemeriksaan penunjang">
          <AreaField
            label="Jenis dan hasil pemeriksaan / interpretasi"
            value={draft.supportExamResults}
            onChange={(value) => set('supportExamResults', value)}
            rows={3}
          />
        </Section>

        <Section letter="I" title="Terapi dan tatalaksana">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-ink">Tabel obat &amp; tindakan</span>
              <button
                type="button"
                onClick={addTherapy}
                className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <Plus size={11} strokeWidth={2} aria-hidden="true" />
                Tambah Obat/Tindakan
              </button>
            </div>
            {therapyItems.length === 0 ? (
              <p className="mt-1.5 rounded-sm border border-dashed border-border px-3 py-2 text-[11px] text-muted">
                Belum ada terapi. Tambahkan obat atau tindakan; obat otomatis diteruskan ke resep elektronik.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {therapyItems.map((item, index) => (
                  <li key={item.id} className="rounded-sm border border-border p-2">
                    <div className="grid gap-1.5 sm:grid-cols-[92px_minmax(0,1.4fr)_60px_minmax(0,1fr)_28px] sm:items-center">
                      <select
                        value={item.kind}
                        onChange={(event) =>
                          updateTherapy(index, {
                            kind: event.target.value as TherapyItem['kind'],
                            name: '',
                          })
                        }
                        aria-label={`Jenis terapi ${index + 1}`}
                        className={smallInput}
                      >
                        <option value="Obat">Obat</option>
                        <option value="Tindakan">Tindakan</option>
                      </select>
                      <input
                        list="therapy-options"
                        value={item.name}
                        onChange={(event) => updateTherapy(index, { name: event.target.value })}
                        placeholder={item.kind === 'Obat' ? 'Nama obat' : 'Nama tindakan'}
                        aria-label={`Nama terapi ${index + 1}`}
                        className={smallInput}
                      />
                      <input
                        type="number"
                        min={1}
                        value={item.qty}
                        onChange={(event) =>
                          updateTherapy(index, { qty: Math.max(1, Number(event.target.value) || 1) })
                        }
                        aria-label={`Jumlah terapi ${index + 1}`}
                        className={`${smallInput} font-mono tabular-nums`}
                      />
                      <input
                        value={item.instruction}
                        onChange={(event) => updateTherapy(index, { instruction: event.target.value })}
                        placeholder="Dosis / aturan pakai"
                        aria-label={`Aturan terapi ${index + 1}`}
                        className={smallInput}
                      />
                      <button
                        type="button"
                        onClick={() => removeTherapy(index)}
                        aria-label={`Hapus terapi ${index + 1}`}
                        className="flex h-9 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-danger-bg hover:text-danger-ink"
                      >
                        <Trash2 size={12} strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <datalist id="therapy-options">
              {(therapyItems.some((item) => item.kind === 'Obat')
                ? catalog.map((drug) => drug.name)
                : services.filter((service) => service.active).map((service) => service.name)
              ).map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </div>
          <AreaField
            label="Catatan terapi / tindakan"
            value={draft.therapy}
            onChange={(value) => set('therapy', value)}
            rows={3}
            placeholder="Rencana terapi, dosis, aturan pakai, jumlah, durasi"
          />
          <AreaField
            label="Edukasi / anjuran perawatan di rumah"
            value={draft.education}
            onChange={(value) => set('education', value)}
            rows={3}
          />
        </Section>

        <Section letter="J" title="Rencana kontrol dan pengesahan">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-ink">Tanggal kontrol</span>
              <DateField
                value={draft.followUpDate || null}
                onChange={(iso) => set('followUpDate', iso ?? '')}
                ariaLabel="Tanggal kontrol"
              />
            </div>
          </div>
          <AreaField
            label="Evaluasi yang direncanakan"
            value={draft.followUpPlan}
            onChange={(value) => set('followUpPlan', value)}
            rows={2}
          />
          <p className="rounded-sm border border-dashed border-border bg-surface-alt px-3 py-2 text-[11px] leading-relaxed text-muted">
            Tanda tangan dokter diminta saat menekan <span className="font-medium text-ink">Simpan
            Rekam Medis</span>. Rekam medis belum tersimpan sebelum tanda tangan dikonfirmasi.
          </p>
          {record.updatedAt && (
            <p className="text-[11px] text-muted">
              Terakhir disimpan {new Date(record.updatedAt).toLocaleString('id-ID')}.
            </p>
          )}
        </Section>

        <div ref={printRef} className="print-area print-only">
          <div className="border-b border-border pb-2">
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-ink">{CLINIC.name}</p>
            <p className="mt-0.5 text-[10px] text-muted">{CLINIC.address}</p>
            <p className="mt-1 text-[11px] font-semibold tracking-[0.1em] text-ink">REKAM MEDIS RAWAT JALAN</p>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-x-6 text-[11px]">
            <div>
              <p className="text-muted">No. RM</p>
              <p className="font-mono text-ink">{booking.rm ?? '—'}</p>
            </div>
            <div>
              <p className="text-muted">Kode kunjungan</p>
              <p className="font-mono text-ink">{booking.code}</p>
            </div>
            <div>
              <p className="text-muted">Nama pasien</p>
              <p className="text-ink">{booking.name}</p>
            </div>
            <div>
              <p className="text-muted">Tanggal / jam</p>
              <p className="font-mono text-ink">
                {recordDate} · {booking.time}
              </p>
            </div>
          </div>

          <PrintTable
            title="B. Anamnesis"
            rows={[
              ['Keluhan utama', draft.chiefComplaint],
              ['Riwayat sekarang', draft.presentIllness],
              ['Riwayat dahulu', draft.pastHistory],
              ['Riwayat keluarga', draft.familyHistory],
              ['Alergi', draft.allergies],
              ['Obat digunakan', medsText],
            ]}
          />

          <PrintVitalGrid
            title="C. Pemeriksaan fisik umum"
            fields={[
              { label: 'Keadaan umum', value: draft.generalCondition },
              {
                label: 'Kesadaran',
                value:
                  draft.consciousness === 'Lainnya'
                    ? `Lainnya — ${draft.consciousnessNote}`
                    : draft.consciousness,
              },
              { label: 'Tekanan darah', value: draft.bloodPressure },
              { label: 'Nadi', value: draft.pulse },
              { label: 'Suhu', value: draft.temperature },
              { label: 'Laju napas', value: draft.respiratoryRate },
              {
                label: 'Berat / tinggi badan',
                value: [draft.weight, draft.height].filter(Boolean).join(' kg / '),
              },
              { label: 'Catatan umum', value: draft.generalNotes },
            ]}
          />

          <PrintTable
            title="D. Pemeriksaan dermatologi — kulit dan adneksa"
            rows={[
              ['Lokasi lesi', draft.lesionLocation],
              ['Jumlah/distribusi', draft.lesionDistribution],
              ['Morfologi', draft.lesionMorphology],
              ['Ukuran/warna/karakter', draft.lesionCharacter],
              ['Deskripsi klinis', draft.skinDescription],
              ['Adneksa', draft.adnexa.join(', ')],
              ['Penunjang', draft.dermSupport.join(', ')],
              ['Peta lokasi lesi', bodyMapText],
            ]}
          />
          <div className="avoid-break mt-2 grid grid-cols-2 gap-3 rounded-sm border border-border p-2">
            <div>
              <p className="text-center text-[9px] uppercase tracking-[0.08em] text-muted">Tampak depan</p>
              <BodyFigure view="depan" value={draft.bodyMap} className="mx-auto h-[200px] w-auto" />
            </div>
            <div>
              <p className="text-center text-[9px] uppercase tracking-[0.08em] text-muted">Tampak belakang</p>
              <BodyFigure view="belakang" value={draft.bodyMap} className="mx-auto h-[200px] w-auto" />
            </div>
          </div>

          <PrintTable
            title="E. Pemeriksaan venereologi"
            rows={[
              ['Riwayat/keluhan', draft.veneralHistory],
              ['Gejala', draft.veneralSymptoms.join(', ')],
              ['Pemeriksaan', draft.genitalExam],
              ['Penunjang', draft.veneralSupport.join(', ')],
              ['Hasil/konseling', draft.veneralResult],
            ]}
          />

          <PrintTable
            title="F. Pemeriksaan estetika"
            rows={[
              ['Tujuan/ekspektasi', draft.aestheticGoals],
              ['Jenis kulit', draft.skinType],
              ['Temuan', draft.aestheticFindings.join(', ')],
              ['Fitzpatrick', draft.fitzpatrick],
              ['Skor/derajat', draft.aestheticScore],
              ['Riwayat tindakan', draft.aestheticHistory],
              ['Foto klinis', draft.clinicalPhoto === 'Ada' ? (draft.clinicalPhotos ?? []).join(', ') || 'Ada' : draft.clinicalPhoto],
              ['Penilaian/area', draft.aestheticAssessment],
              ['Rencana tindakan', draft.aestheticPlan],
            ]}
          />

          <PrintTable
            title="G. Diagnosis"
            rows={[
              ['Diagnosis utama', draft.primaryDiagnosis],
              ['Tambahan/banding', draft.secondaryDiagnosis],
              ['Kode ICD-10', draft.icd10],
              ['Jenis diagnosis', draft.diagnosisType],
            ]}
          />

          <PrintTable
            title="H. Pemeriksaan penunjang"
            rows={[['Jenis/hasil', draft.supportExamResults]]}
          />

          <PrintTable
            title="I. Terapi dan tatalaksana"
            rows={[
              ['Obat/tindakan', therapyText || draft.therapy],
              ['Edukasi', draft.education],
            ]}
          />

          <PrintTable
            title="J. Rencana kontrol dan pengesahan"
            rows={[
              [
                'Tanggal kontrol',
                draft.followUpDate
                  ? new Date(`${draft.followUpDate}T00:00:00`).toLocaleDateString('id-ID', {
                      dateStyle: 'long',
                    })
                  : '',
              ],
              ['Evaluasi', draft.followUpPlan],
            ]}
          />

          <div className="mt-6 flex items-end justify-between text-[11px]">
            <p className="text-muted">Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.</p>
            <div className="text-center">
              <p className="text-muted">Pemeriksa</p>
              {draft.signature ? (
                <img
                  src={draft.signature}
                  alt="Tanda tangan dokter"
                  className="mx-auto mt-1 h-14 w-auto"
                />
              ) : (
                <div className="mt-8" />
              )}
              <div className="mt-1 border-t border-border pt-1 text-ink">{DOCTOR.name}</div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        label="Riwayat rekam medis pasien"
        zClass="z-[70]"
        panelClassName="flex max-h-[80vh] w-full max-w-[560px] flex-col rounded-md border border-border bg-surface shadow-hairline"
      >
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  Riwayat rekam medis
                </p>
                <p className="mt-0.5 text-[14px] font-semibold text-ink">{booking.name}</p>
                <p className="font-mono text-[11px] tabular-nums text-muted">{booking.rm ?? '—'}</p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Tutup riwayat"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink"
              >
                <X size={14} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>
            <div className="scroll-slim flex-1 overflow-y-auto p-4">
              {visitHistory.length === 0 ? (
                <p className="rounded-sm border border-dashed border-border px-4 py-8 text-center text-[12px] text-muted">
                  Belum ada rekam medis kunjungan sebelumnya.
                </p>
              ) : (
                <ol className="space-y-2">
                  {visitHistory.map((visit) => {
                    const saved = visit.code ? medicalRecords[visit.code] : undefined;
                    return (
                      <li key={visit.code ?? `${visit.date}-${visit.diagnosis}`} className="rounded-sm border border-border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[11px] tabular-nums text-muted">{visit.date}</p>
                            <p className="mt-0.5 text-[12px] font-medium text-ink">{visit.diagnosis}</p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{visit.note}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void (async () => {
                                pushToast('Menyiapkan PDF rekam medis…', 'info');
                                const result = await downloadMedicalRecordPdf(
                                  booking,
                                  visit,
                                  saved,
                                  recordPdfFilename(booking.rm ?? booking.code, booking.name),
                                  {
                                    footer: booking.rm ? `RM ${booking.rm}` : undefined,
                                    footerNote:
                                      'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
                                  },
                                );
                                pushToast(
                                  result === 'downloaded'
                                    ? 'PDF rekam medis diunduh.'
                                    : 'PDF rekam medis gagal dibuat. Coba lagi.',
                                  result === 'failed' ? 'error' : 'success',
                                );
                              })();
                            }}
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                          >
                            <Eye size={11} strokeWidth={1.8} aria-hidden="true" /> Lihat
                          </button>
                        </div>
                        <p className="mt-1.5 text-[10px] text-muted">
                          {saved ? 'Rekam medis tersimpan · read-only' : 'Ringkasan kunjungan · read-only'}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
      </Modal>

      <Modal
        open={viewOpen}
        onClose={() => setViewOpen(false)}
        labelledBy="record-view-title"
        zClass="z-[85]"
        panelClassName="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[900px] flex-col overflow-hidden rounded-md border border-border bg-surface shadow-hairline"
      >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    Pratinjau rekam medis
                  </p>
                  <h2 id="record-view-title" className="text-[14px] font-semibold text-ink">
                    {booking.name}
                    <span className="ml-2 font-mono text-[11px] tabular-nums text-muted">
                      {booking.rm ?? booking.code}
                    </span>
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={printRecord} className="btn btn-secondary btn-sm">
                    <Printer size={13} strokeWidth={1.8} aria-hidden="true" />
                    Cetak
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadRecordPdf()}
                    className="btn btn-secondary btn-sm"
                  >
                    <Save size={13} strokeWidth={1.8} aria-hidden="true" />
                    Simpan PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewOpen(false)}
                    aria-label="Tutup pratinjau"
                    className="flex h-8 w-8 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink"
                  >
                    <X size={14} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="scroll-slim flex-1 overflow-auto bg-bg p-3 sm:p-4">
                <iframe
                  title="Pratinjau rekam medis"
                  srcDoc={buildDocumentHtml('Rekam Medis', clinicalBody())}
                  className="mx-auto block w-full max-w-[794px] rounded-sm border border-border bg-white"
                  style={{ aspectRatio: '210 / 297', minHeight: 480 }}
                />
              </div>
      </Modal>

      <Modal
        open={signOpen}
        onClose={() => setSignOpen(false)}
        labelledBy="sign-title"
        zClass="z-[80]"
        panelClassName="flex max-h-[calc(100dvh-2rem)] w-full max-w-[560px] flex-col overflow-y-auto rounded-md border border-border bg-surface p-5 shadow-hairline"
      >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    Pengesahan dokter
                  </p>
                  <h2 id="sign-title" className="mt-0.5 text-[17px] font-semibold text-ink">
                    Tanda tangan dokter
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSignOpen(false)}
                  aria-label="Tutup tanda tangan"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink"
                >
                  <X size={14} strokeWidth={1.7} aria-hidden="true" />
                </button>
              </div>
              <p className="mt-2 rounded-sm bg-warn-bg px-3 py-2 text-[12px] leading-relaxed text-warn-ink">
                Tanda tangan dokter wajib diisi sebelum menyimpan rekam medis.
              </p>
              <div className="mt-3">
                <SignaturePad value={draft.signature} onChange={(value) => set('signature', value)} />
              </div>
              <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setSignOpen(false)}
                  className="btn btn-secondary"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!draft.signature?.trim()) {
                      pushToast(t('rm.signatureRequired'), 'warning');
                      return;
                    }
                    commitSave({ ...draft });
                  }}
                  className="btn btn-primary"
                >
                  Simpan dengan tanda tangan
                </button>
              </div>
      </Modal>
    </Drawer>
  );
}
