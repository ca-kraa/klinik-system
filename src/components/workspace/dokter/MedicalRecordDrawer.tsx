import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '@nanostores/react';
import { AlertTriangle, Check, Eye, History, Plus, Printer, Trash2, Upload, X } from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Drawer from '../../ui/react/Drawer';
import BodyMap, { describeBodyMap } from './BodyMap';
import { $bookings, $catalog, $medicalRecords } from '../../../stores/clinic';
import type { CurrentMedication, MedicalRecord, TherapyItem } from '../../../stores/clinic';
import type { Booking, PastVisit } from '../../../stores/seed';
import { openRecordPdf, printRecordPdf } from '../../../lib/recordPdf';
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

const SERVICE_OPTIONS = [
  'Chemical Peeling',
  'Laser Nd:YAG',
  'Laser Toning',
  'Kauterisasi',
  'Injeksi Intralesi',
  'Ekstraksi Komedo',
  'Krioterapi',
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
          Hapus
        </button>
      </div>
    </div>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  record: MedicalRecord;
  onSave: (record: MedicalRecord) => void;
}

export default function MedicalRecordDrawer({ open, onClose, booking, record, onSave }: Props) {
  const [draft, setDraft] = useState<MedicalRecord>(record);
  const [venerealOpen, setVenerealOpen] = useState(false);
  const [aestheticOpen, setAestheticOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(TABS[0].id);
  const [photos, setPhotos] = useState<{ name: string; url?: string }[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const catalog = useStore($catalog);
  const bookings = useStore($bookings);
  const medicalRecords = useStore($medicalRecords);

  useEffect(() => {
    if (!open) return;
    setDraft(record);
    setVenerealOpen(false);
    setAestheticOpen(false);
    setActiveTab(TABS[0].id);
    setHistoryOpen(false);
    setPhotos((record.clinicalPhotos ?? []).map((name) => ({ name })));
  }, [open, booking.code]);

  const visitHistory: PastVisit[] = Array.from(
    new Map(
      bookings
        .filter((item) => item.rm && item.rm === booking.rm)
        .flatMap((item) => item.history ?? [])
        .filter((visit) => visit.code !== booking.code)
        .map((visit) => [visit.code ?? `${visit.date}-${visit.diagnosis}`, visit] as const),
    ).values(),
  );

  const set = <K extends keyof MedicalRecord>(key: K, value: MedicalRecord[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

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
  const setTherapyItems = (next: TherapyItem[]) => set('therapyItems', next);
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

  const documentVisit: PastVisit = {
    date: recordDate,
    diagnosis: draft.primaryDiagnosis || 'Belum ada diagnosis',
    note: draft.therapy || '',
    code: booking.code,
  };

  // Formulir dan dokumen memakai data yang sama, termasuk baris obat dan terapi
  // yang disusun dari item, agar PDF Lihat = PDF Cetak.
  const documentRecord: MedicalRecord = {
    ...draft,
    currentMeds: medsText,
    therapy: therapyText || draft.therapy,
    bodyMap: bodyMapText ? [bodyMapText] : draft.bodyMap,
  };

  // Cetak dan Lihat memakai generator PDF yang sama; tidak ada template HTML
  // terpisah yang bisa menyimpang dari PDF.
  const printRecord = () => {
    const result = printRecordPdf(booking, documentVisit, documentRecord);
    pushToast(
      result === 'opened'
        ? 'PDF rekam medis dibuka. Dialog cetak muncul otomatis; bila tidak, tekan Ctrl+P di tab PDF.'
        : 'Pop-up diblokir. PDF rekam medis diunduh dan siap dicetak.',
      result === 'opened' ? 'success' : 'warning',
    );
  };

  // Lihat: dokumen PDF read-only di tab baru, identik dengan hasil cetak.
  const viewRecord = () => {
    const opened = openRecordPdf(booking, documentVisit, documentRecord);
    pushToast(
      opened ? 'PDF rekam medis dibuka di tab baru.' : 'PDF rekam medis diunduh.',
      'info',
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
            onClick={() => onSave(draft)}
            className="h-10 flex-1 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            Simpan Rekam Medis
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
          <span>Rekam Medis</span>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-ink">{booking.name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{booking.code}</span>
        </nav>
        <div className="sticky -top-5 z-20 -mx-6 -mt-5 border-b border-border bg-bg px-6 py-2">
          <div className="flex items-center gap-2">
          <div className="scroll-slim flex min-w-0 flex-1 gap-1 overflow-x-auto" role="tablist" aria-label="Bagian rekam medis">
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
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <History size={12} strokeWidth={1.8} aria-hidden="true" /> Riwayat
          </button>
          </div>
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
            <ChipGroup
              label="Diagnosis kerja / final"
              options={['Kerja', 'Final']}
              value={draft.diagnosisType ? [draft.diagnosisType] : []}
              onChange={(next) => set('diagnosisType', (next[0] as MedicalRecord['diagnosisType']) ?? '')}
              single
            />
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
                : SERVICE_OPTIONS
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
          <SignaturePad value={draft.signature} onChange={(value) => set('signature', value)} />
          {record.updatedAt && (
            <p className="text-[11px] text-muted">
              Terakhir disimpan {new Date(record.updatedAt).toLocaleString('id-ID')}.
            </p>
          )}
        </Section>

              </div>

      {historyOpen &&
        createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div
            className="anim-fade absolute inset-0 bg-ink/30"
            onClick={() => setHistoryOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Riwayat rekam medis pasien"
            className="anim-scale relative flex max-h-[80vh] w-full max-w-[560px] flex-col rounded-md border border-border bg-surface shadow-hairline"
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
                              const opened = openRecordPdf(booking, visit, saved);
                              pushToast(
                                opened ? 'PDF rekam medis dibuka di tab baru.' : 'PDF rekam medis diunduh.',
                                'info',
                              );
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
          </div>
        </div>,
        document.body,
      )}
    </Drawer>
  );
}
