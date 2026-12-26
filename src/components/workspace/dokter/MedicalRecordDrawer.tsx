import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '@nanostores/react';
import { AlertTriangle, Check, Eye, History, Lock, Pencil, Plus, Printer, Save, Trash2, Upload, X } from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Drawer from '../../ui/react/Drawer';
import Modal from '../../ui/react/Modal';
import Select from '../../ui/react/Select';
import BodyMap from './BodyMap';
import {
  $bookings,
  $catalog,
  $medicalRecords,
  $services,
  $sessionId,
  $staff,
  $stock,
  findPatientByRm,
} from '../../../stores/clinic';
import type { CurrentMedication, MedicalRecord, TherapyItem } from '../../../stores/clinic';
import {
  defaultDosageOptionsFor,
  etiketOf,
  type Booking,
  type Drug,
  type PastVisit,
} from '../../../stores/seed';
import { isDesktopApp } from '../../../lib/platform';
import { formatIDR } from '../../../lib/format';
import { buildMedicalRecordDocumentHtml } from '../../../lib/medicalRecordDoc';
import { api } from '../../../lib/api';
import { printMedicalRecord } from '../../../lib/medicalRecordPrint';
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
import { compressImageToDataUrl } from '../../../lib/image';
import AllergyEditor from '../AllergyEditor';
import RecordDocumentModal from './RecordDocumentModal';
import RecordPreviewFrame from './RecordPreviewFrame';
import ClinicalPhotoLightbox from '../../ui/react/ClinicalPhotoLightbox';
import ClinicalPhotoThumb from '../../ui/react/ClinicalPhotoThumb';
import { pushToast } from '../../ui/react/Toast';
import {
  clinicalPhotoItems,
  isClinicalPhotoSource,
  type ClinicalPhotoItem,
} from '../../../lib/clinicalPhotos';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const areaClass =
  'w-full rounded-sm border border-border bg-surface p-3 text-[13px] leading-relaxed text-ink placeholder:text-muted/70 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const smallInput =
  'h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted/70 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const TABS = [
  { id: 'section-b', label: 'Anamnesis & Fisik' },
  { id: 'section-d', label: 'Dermatologi' },
  { id: 'section-e', label: 'Venereologi' },
  { id: 'section-f', label: 'Estetika' },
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
  invalid = false,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  invalid?: boolean;
  error?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-ink">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid || undefined}
        className={`${inputClass} ${type === 'date' ? 'font-mono tabular-nums' : ''}`}
        placeholder={placeholder}
      />
      {invalid && error && (
        <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
          {error}
        </span>
      )}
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

function MedicineCombobox({
  value,
  catalog,
  ariaLabel,
  onChange,
  onSelect,
}: {
  value: string;
  catalog: Drug[];
  ariaLabel: string;
  onChange: (value: string) => void;
  onSelect: (drug: Drug) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menu, setMenu] = useState<{ top: number; left: number; width: number; above: boolean } | null>(
    null,
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const query = value.trim().toLowerCase();
  const matches = (
    query
      ? catalog.filter(
          (drug) =>
            String(drug.code ?? '').toLowerCase().includes(query) ||
            drug.name.toLowerCase().includes(query),
        )
      : catalog
  ).slice(0, 8);

  const measureList = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const width = Math.max(220, Math.min(Math.max(rect.width, 260), window.innerWidth - 16));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const above = spaceBelow < 240 && rect.top > 240;
    return {
      top: above ? rect.top - 4 : rect.bottom + 4,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      width,
      above,
    };
  };

  const openList = () => {
    const next = measureList();
    if (!next) return;
    setMenu(next);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const reposition = () => {
      const next = measureList();
      if (next) setMenu(next);
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && listRef.current?.contains(target)) return;
      reposition();
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  useEffect(() => {
    setActiveIndex((current) => (current < matches.length ? current : 0));
  }, [matches.length]);

  const select = (drug: Drug) => {
    onChange(drug.name);
    onSelect(drug);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <div className="flex h-9 items-center gap-1 rounded-sm border border-border bg-surface pl-2.5 pr-1 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2 focus-within:ring-offset-bg">
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls="medicine-combobox-list"
          aria-activedescendant={
            open && matches[activeIndex] ? `medicine-option-${activeIndex}` : undefined
          }
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setActiveIndex(0);
            openList();
          }}
          onFocus={openList}
          onBlur={() => window.setTimeout(() => setOpen(false), 160)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (!open) openList();
              else setActiveIndex((current) => Math.min(matches.length - 1, current + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((current) => Math.max(0, current - 1));
            } else if (event.key === 'Enter' && open && matches[activeIndex]) {
              event.preventDefault();
              select(matches[activeIndex]);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setOpen(false);
            }
          }}
          placeholder={t('rm.medicineSearchPlaceholder')}
          aria-label={ariaLabel}
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent text-[12px] text-ink placeholder:text-muted/70 focus:outline-none"
        />
        {value && (
          <button
            type="button"
            aria-label={t('rm.medicineClear')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange('');
              setActiveIndex(0);
              inputRef.current?.focus();
              openList();
            }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X size={11} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
      {open &&
        menu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={listRef}
            style={{
              position: 'fixed',
              top: menu.top,
              left: menu.left,
              width: menu.width,
              transform: menu.above ? 'translateY(-100%)' : undefined,
            }}
            data-placement={menu.above ? 'top' : 'bottom'}
            className={`z-[60] overflow-hidden rounded-lg border border-border bg-surface shadow-hairline ${
              menu.above ? 'anim-menu-up' : 'anim-menu-down'
            }`}
          >
            <ul
              id="medicine-combobox-list"
              role="listbox"
              aria-label={t('rm.medicineListLabel')}
              className="scroll-slim max-h-60 overflow-y-auto p-1"
            >
              {matches.length === 0 ? (
                <li className="px-3 py-2 text-[11px] text-muted">{t('rm.medicineEmpty')}</li>
              ) : (
                matches.map((drug, index) => {
                  const active = index === activeIndex;
                  return (
                    <li key={`${drug.code ?? ''}-${drug.name}`} role="presentation">
                      <button
                        type="button"
                        id={`medicine-option-${index}`}
                        role="option"
                        aria-selected={active}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => select(drug)}
                        className={`flex w-full flex-col gap-0.5 rounded-md px-3 py-2 text-left transition-colors ${
                          active ? 'bg-sand text-sand-ink' : 'text-ink hover:bg-sand'
                        }`}
                      >
                        <span className="flex items-baseline gap-1.5">
                          <span className="shrink-0 font-mono text-[10px] font-semibold tabular-nums text-brand">
                            {drug.code ?? '—'}
                          </span>
                          <span className="truncate text-[11px] font-medium">{drug.name}</span>
                        </span>
                        <span className="pl-0 text-[10px] text-muted">
                          {etiketOf(drug.route)} · {formatIDR(drug.price)}
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          document.body,
        )}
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
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastEmitted = useRef(value);

  // Sinkronkan hanya bila nilai berubah dari luar (mis. draft direstore).
  // Ketikan pengguna tidak pernah ditimpa balik oleh nilai turunan.
  useEffect(() => {
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    setQuery(value);
  }, [value]);

  const emit = (next: string) => {
    lastEmitted.current = next;
    onChange(next);
  };

  // Popup dirender lewat portal dengan posisi fixed supaya tidak terpotong
  // kotak section atau area scroll drawer.
  const measureList = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const width = Math.min(rect.width, Math.max(120, window.innerWidth - 16));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const above = spaceBelow < 230 && rect.top > 230;
    return {
      top: above ? rect.top - 4 : rect.bottom + 4,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      width,
      above,
    };
  };

  const openList = () => {
    const next = measureList();
    if (!next) return;
    setMenu(next);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const reposition = () => {
      const next = measureList();
      if (next) setMenu(next);
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && listRef.current?.contains(target)) return;
      reposition();
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const matches = q
    ? ICD10.filter(
        (item) =>
          item.code.toLowerCase().includes(q) ||
          item.label.toLowerCase().includes(q) ||
          `${item.code} — ${item.label}`.toLowerCase().includes(q),
      ).slice(0, 6)
    : ICD10.slice(0, 6);

  const clear = () => {
    setQuery('');
    emit('');
    inputRef.current?.focus();
    openList();
  };

  return (
    <div ref={rootRef} className="relative">
      <label className="mb-1.5 block text-[12px] font-medium text-ink" htmlFor="icd10-combobox">
        Kode ICD-10
      </label>
      <div className="flex h-10 items-center gap-1 rounded-lg border border-border bg-surface pl-3 pr-1.5 transition-colors focus-within:border-brand focus-within:ring-1 focus-within:ring-brand">
        <input
          ref={inputRef}
          id="icd10-combobox"
          value={query}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            emit(next);
            openList();
          }}
          onFocus={openList}
          onBlur={() => window.setTimeout(() => setOpen(false), 160)}
          placeholder="Cari kode atau diagnosis, mis. L70.0"
          aria-label="Kode ICD-10"
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted/70 focus:outline-none"
        />
        {(query || value) && (
          <button
            type="button"
            aria-label="Hapus kode ICD-10"
            onMouseDown={(event) => event.preventDefault()}
            onClick={clear}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X size={13} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
      {open &&
        menu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={listRef}
            style={{
              position: 'fixed',
              top: menu.top,
              left: menu.left,
              width: menu.width,
              transform: menu.above ? 'translateY(-100%)' : undefined,
            }}
            data-placement={menu.above ? 'top' : 'bottom'}
            className={`z-[60] overflow-hidden rounded-lg border border-border bg-surface shadow-hairline ${menu.above ? 'anim-menu-up' : 'anim-menu-down'}`}
          >
            <ul
              role="listbox"
              aria-label="Pilihan kode ICD-10"
              className="scroll-slim max-h-52 overflow-y-auto p-1"
            >
              {matches.length === 0 ? (
                <li className="px-3 py-2 text-[11px] text-muted">Tidak ada kode cocok.</li>
              ) : (
                matches.map((item) => {
                  const full = `${item.code} — ${item.label}`;
                  const active = query.trim() === full;
                  return (
                    <li key={item.code}>
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setQuery(full);
                          emit(full);
                          setOpen(false);
                        }}
                        className={`flex w-full items-baseline gap-2 rounded-md px-3 py-2 text-left transition-colors ${
                          active ? 'bg-sand text-sand-ink' : 'text-ink hover:bg-sand'
                        }`}
                      >
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-brand">
                          {item.code}
                        </span>
                        <span className="truncate text-[11px]">{item.label}</span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Pangkas area transparan di sekitar goresan tanda tangan sebelum disimpan. */
const cropSignatureCanvas = (canvas: HTMLCanvasElement): string => {
  const context = canvas.getContext('2d');
  if (!context) return canvas.toDataURL('image/png');
  const { width, height } = canvas;
  const pixels = context.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return '';
  const padding = 8;
  const cropWidth = Math.min(width, maxX - minX + 1 + padding * 2);
  const cropHeight = Math.min(height, maxY - minY + 1 + padding * 2);
  const startX = Math.max(0, Math.min(width - cropWidth, minX - padding));
  const startY = Math.max(0, Math.min(height - cropHeight, minY - padding));
  const output = document.createElement('canvas');
  output.width = cropWidth;
  output.height = cropHeight;
  const target = output.getContext('2d');
  if (!target) return canvas.toDataURL('image/png');
  target.drawImage(canvas, startX, startY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
  return output.toDataURL('image/png');
};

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
    image.onload = () => {
      // Gambar ulang secara proporsional di tengah kanvas agar tanda tangan
      // yang sudah dipangkas tidak melebar mengikuti ukuran kanvas.
      const scale = Math.min(canvas.width / image.width, canvas.height / image.height, 1);
      const width = image.width * scale;
      const height = image.height * scale;
      context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    };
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
    if (canvas) onChange(cropSignatureCanvas(canvas));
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
const SECTION_KEY_PREFIX = 'dv_clinic:rm-sections:';

interface SectionState {
  venereal: boolean;
  aesthetic: boolean;
}

const readSectionState = (code: string): SectionState => {
  try {
    const raw = window.localStorage.getItem(`${SECTION_KEY_PREFIX}${code}`);
    if (!raw) return { venereal: false, aesthetic: false };
    const parsed = JSON.parse(raw) as Partial<SectionState>;
    return { venereal: parsed.venereal === true, aesthetic: parsed.aesthetic === true };
  } catch {
    return { venereal: false, aesthetic: false };
  }
};

const writeSectionState = (code: string, state: SectionState): void => {
  try {
    window.localStorage.setItem(`${SECTION_KEY_PREFIX}${code}`, JSON.stringify(state));
  } catch {
    // localStorage bisa tidak tersedia (mode privat); state tetap jalan di sesi ini.
  }
};

export default function MedicalRecordDrawer({ open, onClose, booking, record, onSave, onTherapyChange }: Props) {
  const [draft, setDraft] = useState<MedicalRecord>(record);
  const [venerealOpen, setVenerealOpen] = useState(false);
  const [aestheticOpen, setAestheticOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(TABS[0].id);
  const [photos, setPhotos] = useState<{ name: string; url?: string }[]>([]);
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewVisit, setPreviewVisit] = useState<PastVisit | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [pendingDraft, setPendingDraft] = useState<DraftEnvelope<MedicalRecord> | null>(null);
  const [signOpen, setSignOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [diagnosisInvalid, setDiagnosisInvalid] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [historyLightbox, setHistoryLightbox] = useState<{
    photos: ClinicalPhotoItem[];
    index: number;
  } | null>(null);
  const latestDraft = useRef<MedicalRecord>(draft);
  const dirty = useRef(false);
  const sessionId = useStore($sessionId);
  const { t } = useI18n();
  const catalog = useStore($catalog);
  const stock = useStore($stock);
  const services = useStore($services);
  const bookings = useStore($bookings);
  const medicalRecords = useStore($medicalRecords);
  const desktop = typeof window !== 'undefined' && isDesktopApp();
  const draftKeyOfVisit = draftKey({ sessionId, bookingCode: booking.code, rm: booking.rm });

  useEffect(() => {
    if (!open) return;
    setDraft(record);
    const savedSections = readSectionState(booking.code);
    setVenerealOpen(savedSections.venereal);
    setAestheticOpen(savedSections.aesthetic);
    setActiveTab(TABS[0].id);
    setHistoryOpen(false);
    setLightboxIndex(null);
    setHistoryLightbox(null);
    setPhotos(
      (record.clinicalPhotos ?? []).map((src, index) => ({
        name: record.clinicalPhotoNames?.[index]?.trim() || `Foto klinis ${index + 1}`,
        url: isClinicalPhotoSource(src) ? src : undefined,
      })),
    );
    setPhotoBusy(false);
    setSavedAt(null);
    setSignOpen(false);
    setDiagnosisInvalid(false);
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

  // Simpan status buka/tutup bagian pemeriksaan per rekam medis agar tetap
  // sama saat drawer ditutup lalu dibuka kembali.
  useEffect(() => {
    if (!open) return;
    writeSectionState(booking.code, { venereal: venerealOpen, aesthetic: aestheticOpen });
  }, [open, booking.code, venerealOpen, aestheticOpen]);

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
    setPhotos(
      (pendingDraft.data.clinicalPhotos ?? []).map((src, index) => ({
        name:
          pendingDraft.data.clinicalPhotoNames?.[index]?.trim() || `Foto klinis ${index + 1}`,
        url: isClinicalPhotoSource(src) ? src : undefined,
      })),
    );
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
    if (!draft.primaryDiagnosis.trim()) {
      setDiagnosisInvalid(true);
      setActiveTab('section-g');
      focusFirstInvalid();
      return;
    }
    setDiagnosisInvalid(false);
    // Tanda tangan selalu diminta saat menyimpan, bukan di dalam formulir.
    // Rekam medis baru tersimpan setelah dokter menggambar dan mengonfirmasi.
    setSignOpen(true);
  };

  const commitSave = (recordToSave: MedicalRecord = draft) => {
    clearDraft(draftKeyOfVisit);
    dirty.current = false;
    setSavedAt(null);
    setSignOpen(false);
    const signerId = $sessionId.get() ?? recordToSave.signatureBy;
    const signerName = $staff.get().find((member) => member.id === signerId)?.name?.trim();
    onSave({
      ...recordToSave,
      signatureBy: signerId,
      signatureByName: signerName || recordToSave.signatureByName,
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

  const draftPhotoItems: ClinicalPhotoItem[] = photos.flatMap((photo, index) =>
    photo.url
      ? [{ id: `upload-${index}`, url: photo.url, filename: photo.name }]
      : [],
  );

  const set = <K extends keyof MedicalRecord>(key: K, value: MedicalRecord[K]) => {
    dirty.current = true;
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

  const addPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setPhotoBusy(true);
    const startIndex = (draft.clinicalPhotoNames?.length ?? photos.length) + 1;
    const next: Array<{ name: string; url: string }> = [];
    for (const file of Array.from(files)) {
      try {
        const url = await compressImageToDataUrl(file);
        next.push({ name: `Foto klinis ${startIndex + next.length}`, url });
      } catch {
        pushToast(`Foto ${file.name} gagal diproses.`, 'warning');
      }
    }
    setPhotoBusy(false);
    if (next.length === 0) return;
    setPhotos((current) => [...current, ...next]);
    set('clinicalPhotos', [...(draft.clinicalPhotos ?? []), ...next.map((photo) => photo.url)]);
    set('clinicalPhotoNames', [...(draft.clinicalPhotoNames ?? []), ...next.map((photo) => photo.name)]);
  };

  const removePhoto = (index: number) => {
    const nextPhotos = photos.filter((_, itemIndex) => itemIndex !== index);
    setLightboxIndex(null);
    setRenamingIndex(null);
    setPhotos(nextPhotos);
    set(
      'clinicalPhotos',
      nextPhotos.map((photo) => photo.url ?? photo.name),
    );
    set(
      'clinicalPhotoNames',
      nextPhotos.map((photo) => photo.name),
    );
  };

  const startRenamePhoto = (index: number) => {
    setRenamingIndex(index);
    setRenameDraft(photos[index]?.name ?? '');
  };

  const commitRenamePhoto = (index: number) => {
    const label = renameDraft.trim() || `Foto klinis ${index + 1}`;
    const nextPhotos = photos.map((photo, itemIndex) =>
      itemIndex === index ? { ...photo, name: label } : photo,
    );
    setPhotos(nextPhotos);
    set(
      'clinicalPhotoNames',
      nextPhotos.map((photo) => photo.name),
    );
    setRenamingIndex(null);
    setRenameDraft('');
  };

  const recordDate = booking.date
    ? new Date(`${booking.date}T00:00:00`).toLocaleDateString('id-ID', { dateStyle: 'long' })
    : new Date().toLocaleDateString('id-ID', { dateStyle: 'long' });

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

  // Sumber dokumen yang sama untuk pratinjau, cetak, dan PDF server: template
  // rekam medis klinis, bukan salinan DOM formulir.
  const visitOfDraft = () => ({
    date: recordDate,
    diagnosis: draft.primaryDiagnosis,
    note: draft.therapy,
    code: booking.code,
  });
  const clinicalHtml = (): string =>
    buildMedicalRecordDocumentHtml(
      booking,
      visitOfDraft(),
      draft,
      {
        patient: booking.rm ? findPatientByRm(booking.rm) : undefined,
        title: `${booking.name} - Rekam Medis`,
      },
    );

  // Cetak memakai HTML halaman A4 yang sama dengan Download PDF.
  const printRecord = async () => {
    // Jangan tutup drawer setelah mencetak: pengguna mungkin ingin lanjut
    // melihat atau menyimpan rekam medis.
    const ok = await printMedicalRecord(
      booking,
      {
        date: recordDate,
        diagnosis: draft.primaryDiagnosis,
        note: draft.therapy,
        code: booking.code,
      },
      draft,
      {
        footer: booking.rm ?? booking.code,
        footerNote: 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
      },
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
    // Simpan draf terbaru ke server agar PDF memuat isian yang sedang tampil.
    await api.saveMedicalRecordNow(booking.code, draft);
    const result = await downloadMedicalRecordPdf(
      booking,
      visitOfDraft(),
      draft,
      recordPdfFilename(booking.rm ?? booking.code, booking.name),
      {
        footer: booking.rm ?? booking.code,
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
                <span className="font-semibold">Alergi:</span>{' '}
                {draft.allergies
                  .split(/[\n,]+/)
                  .map((item) => item.trim())
                  .filter(Boolean)
                  .join(', ')}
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
              label="Bentuk dan Susunan"
              value={draft.lesionMorphology}
              onChange={(value) => set('lesionMorphology', value)}
              placeholder="makula, papul, plak, vesikel"
            />
            <TextField
              label="Batas Lesi"
              value={draft.lesionCharacter}
              onChange={(value) => set('lesionCharacter', value)}
            />
          </div>
          <AreaField
            label="Efloresensi"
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
          id="section-f"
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
              label={
                photos.length > 0
                  ? `${t('clinicalPhoto.label')} · ${
                      photos.length > 1
                        ? t('rm.photoStatusMany', { count: photos.length })
                        : t('rm.photoStatusOne')
                    }`
                  : t('clinicalPhoto.label')
              }
              options={['Ada', 'Tidak']}
              value={draft.clinicalPhoto ? [draft.clinicalPhoto] : []}
              onChange={(next) => {
                const value = (next[0] as MedicalRecord['clinicalPhoto']) ?? '';
                set('clinicalPhoto', value);
                if (value !== 'Ada') {
                  setPhotos([]);
                  setRenamingIndex(null);
                  set('clinicalPhotos', []);
                  set('clinicalPhotoNames', []);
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
                <span className="text-[12px] font-medium text-ink">
                  {photoBusy ? 'Memproses foto…' : 'Tarik foto atau klik untuk memilih'}
                </span>
                <span className="text-[10px] text-muted">
                  Format gambar, bisa multiple untuk before-after atau sudut berbeda.
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(event) => {
                    void addPhotos(event.target.files);
                    event.target.value = '';
                  }}
                />
              </label>

              {photos.length > 0 && (
                <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {photos.map((photo, index) => {
                    const lightboxAt = draftPhotoItems.findIndex(
                      (item) => item.id === `upload-${index}`,
                    );
                    return (
                      <li key={`${photo.name}-${index}`} className="overflow-hidden rounded-sm border border-border bg-surface">
                        <div className="flex h-20 items-center justify-center bg-surface-alt">
                          {photo.url ? (
                            <ClinicalPhotoThumb
                              src={photo.url}
                              filename={photo.name}
                              onClick={() => setLightboxIndex(lightboxAt >= 0 ? lightboxAt : 0)}
                              className="h-20 w-full rounded-none"
                              imgClassName="h-20 w-full"
                            />
                          ) : (
                            <span className="text-[10px] text-muted">Tersimpan di rekam medis</span>
                          )}
                        </div>
                        {renamingIndex === index ? (
                          <div className="flex items-center gap-1 px-1.5 py-1.5">
                            <input
                              autoFocus
                              value={renameDraft}
                              onChange={(event) => setRenameDraft(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  commitRenamePhoto(index);
                                } else if (event.key === 'Escape') {
                                  event.preventDefault();
                                  setRenamingIndex(null);
                                  setRenameDraft('');
                                }
                              }}
                              placeholder={t('rm.photoLabelPlaceholder')}
                              aria-label={t('rm.photoRename')}
                              className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-surface px-1.5 text-[10px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-1 focus-visible:ring-brand"
                            />
                            <button
                              type="button"
                              onClick={() => commitRenamePhoto(index)}
                              aria-label={t('rm.photoRenameSave')}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-ok-ink hover:bg-ok-bg"
                            >
                              <Check size={11} strokeWidth={2.2} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingIndex(null);
                                setRenameDraft('');
                              }}
                              aria-label={t('rm.photoRenameCancel')}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-sand hover:text-ink"
                            >
                              <X size={10} strokeWidth={2} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                            <span className="truncate text-[10px] text-muted">{photo.name}</span>
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => startRenamePhoto(index)}
                                aria-label={t('rm.photoRename')}
                                title={t('rm.photoRename')}
                                className="flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-sand hover:text-ink"
                              >
                                <Pencil size={10} strokeWidth={1.9} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removePhoto(index)}
                                aria-label={`Hapus foto ${photo.name}`}
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-danger-bg hover:text-danger-ink"
                              >
                                <X size={10} strokeWidth={2} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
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
            onChange={(value) => {
              set('primaryDiagnosis', value);
              if (diagnosisInvalid) setDiagnosisInvalid(false);
            }}
            invalid={diagnosisInvalid}
            error="Diagnosis utama wajib diisi sebelum menyimpan."
          />
          <TextField
            label="Diagnosis tambahan / diagnosis banding"
            value={draft.secondaryDiagnosis}
            onChange={(value) => set('secondaryDiagnosis', value)}
          />
          <Icd10Field value={draft.icd10} onChange={(value) => set('icd10', value)} />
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
                {t('rm.therapyAdd')}
              </button>
            </div>
            {therapyItems.length === 0 ? (
              <p className="mt-1.5 rounded-sm border border-dashed border-border px-3 py-2 text-[11px] text-muted">
                Belum ada terapi. Tambahkan obat atau tindakan; obat otomatis diteruskan ke resep elektronik.
              </p>
            ) : (
              <>
              <div className="mt-2 hidden grid-cols-[92px_minmax(0,1.4fr)_60px_minmax(0,1fr)_28px] gap-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted sm:grid">
                <span>{t('rm.therapyColKind')}</span>
                <span>{t('rm.therapyColName')}</span>
                <span>{t('rm.therapyColQty')}</span>
                <span>{t('rm.therapyColAction')}</span>
                <span aria-hidden="true" />
              </div>
              <ul className="mt-1.5 space-y-1.5">
                {therapyItems.map((item, index) => (
                  <li key={item.id} className="rounded-sm border border-border p-2">
                    <div className="grid gap-1.5 sm:grid-cols-[92px_minmax(0,1.4fr)_60px_minmax(0,1fr)_28px] sm:items-center">
                      <Select
                        value={item.kind}
                        ariaLabel={`Jenis terapi ${index + 1}`}
                        size="xs"
                        options={[
                          { value: 'Obat', label: 'Obat' },
                          { value: 'Tindakan', label: 'Tindakan' },
                        ]}
                        onChange={(next) =>
                          updateTherapy(index, {
                            kind: next as TherapyItem['kind'],
                            name: '',
                          })
                        }
                      />
                      {item.kind === 'Obat' ? (
                        <MedicineCombobox
                          value={item.name}
                          catalog={catalog}
                          ariaLabel={`Nama terapi ${index + 1}`}
                          onChange={(next) => updateTherapy(index, { name: next })}
                          onSelect={(drug) => {
                            const matchedStock = stock.find(
                              (row) => row.name.toLowerCase() === drug.name.toLowerCase(),
                            );
                            const doses =
                              matchedStock?.dosageOptions?.length
                                ? matchedStock.dosageOptions
                                : defaultDosageOptionsFor(matchedStock?.unit);
                            updateTherapy(index, {
                              name: drug.name,
                              instruction: item.instruction.trim() || doses[0] || drug.dosage,
                            });
                          }}
                        />
                      ) : (
                        <input
                          list="therapy-options"
                          value={item.name}
                          onChange={(event) => updateTherapy(index, { name: event.target.value })}
                          placeholder="Nama tindakan"
                          aria-label={`Nama terapi ${index + 1}`}
                          className={smallInput}
                        />
                      )}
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
                      {(() => {
                        const matchedStock =
                          item.kind === 'Obat'
                            ? stock.find(
                                (row) => row.name.toLowerCase() === item.name.trim().toLowerCase(),
                              )
                            : undefined;
                        const doses = matchedStock?.dosageOptions?.length
                          ? matchedStock.dosageOptions
                          : item.kind === 'Obat'
                            ? defaultDosageOptionsFor(matchedStock?.unit)
                            : [];
                        const listId = `therapy-dose-${item.id}`;
                        return (
                          <>
                            <input
                              value={item.instruction}
                              list={doses.length > 0 ? listId : undefined}
                              onChange={(event) =>
                                updateTherapy(index, { instruction: event.target.value })
                              }
                              placeholder={
                                doses.length > 0 ? doses[0] : 'Dosis / aturan pakai'
                              }
                              aria-label={`Aturan terapi ${index + 1}`}
                              className={smallInput}
                            />
                            {doses.length > 0 && (
                              <datalist id={listId}>
                                {doses.map((dose) => (
                                  <option key={dose} value={dose} />
                                ))}
                              </datalist>
                            )}
                          </>
                        );
                      })()}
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
              </>
            )}
            <datalist id="therapy-options">
              {services
                .filter((service) => service.active)
                .map((service) => service.name)
                .map((option) => (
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
                    const savedPhotos = clinicalPhotoItems(saved);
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
                            onClick={() => setPreviewVisit(visit)}
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                          >
                            <Eye size={11} strokeWidth={1.8} aria-hidden="true" /> Lihat Rekam Medis
                          </button>
                        </div>
                        {savedPhotos.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {savedPhotos.map((photo, photoIndex) => (
                              <ClinicalPhotoThumb
                                key={photo.id}
                                src={photo.url}
                                filename={photo.filename}
                                onClick={() =>
                                  setHistoryLightbox({ photos: savedPhotos, index: photoIndex })
                                }
                                className="h-14 w-14 border border-border"
                                imgClassName="h-14 w-14"
                              />
                            ))}
                          </div>
                        )}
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

      <RecordDocumentModal
        open={previewVisit !== null}
        onClose={() => setPreviewVisit(null)}
        booking={booking}
        visit={
          previewVisit ?? { date: recordDate, diagnosis: draft.primaryDiagnosis, note: draft.therapy, code: booking.code }
        }
      />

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
                  {desktop && (
                    <button
                      type="button"
                      onClick={() => void downloadRecordPdf()}
                      className="btn btn-secondary btn-sm"
                    >
                      <Save size={13} strokeWidth={1.8} aria-hidden="true" />
                      Unduh PDF
                    </button>
                  )}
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
                <RecordPreviewFrame
                  title="Pratinjau rekam medis"
                  html={clinicalHtml()}
                  photos={clinicalPhotoItems(draft)}
                  className="mx-auto block w-full max-w-[794px] rounded-sm border border-border bg-white"
                  style={{ aspectRatio: '210 / 297', minHeight: 480 }}
                />
              </div>
      </Modal>

      <ClinicalPhotoLightbox
        photos={draftPhotoItems}
        initialIndex={lightboxIndex ?? 0}
        open={lightboxIndex !== null}
        onClose={() => setLightboxIndex(null)}
      />
      <ClinicalPhotoLightbox
        photos={historyLightbox?.photos ?? []}
        initialIndex={historyLightbox?.index ?? 0}
        open={historyLightbox !== null}
        onClose={() => setHistoryLightbox(null)}
      />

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
