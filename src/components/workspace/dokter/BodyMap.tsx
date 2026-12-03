import { useState } from 'react';
import Segmented from '../../ui/react/Segmented';

type BodyView = 'depan' | 'belakang';

const VIEW_OPTIONS = [
  { value: 'depan', label: 'Tampak depan' },
  { value: 'belakang', label: 'Tampak belakang' },
];

export const BODY_MAP_LABELS: Record<string, string> = {
  'depan:kepala': 'Kepala & wajah',
  'depan:leher': 'Leher',
  'depan:dada': 'Dada',
  'depan:perut': 'Perut',
  'depan:genital': 'Genital / perianal',
  'depan:lengan-atas-kanan': 'Lengan atas kanan',
  'depan:lengan-bawah-kanan': 'Lengan bawah kanan',
  'depan:tangan-kanan': 'Tangan kanan',
  'depan:lengan-atas-kiri': 'Lengan atas kiri',
  'depan:lengan-bawah-kiri': 'Lengan bawah kiri',
  'depan:tangan-kiri': 'Tangan kiri',
  'depan:paha-kanan': 'Paha kanan',
  'depan:tungkai-kanan': 'Tungkai kanan',
  'depan:kaki-kanan': 'Kaki kanan',
  'depan:paha-kiri': 'Paha kiri',
  'depan:tungkai-kiri': 'Tungkai kiri',
  'depan:kaki-kiri': 'Kaki kiri',
  'belakang:kepala': 'Kepala belakang',
  'belakang:tengkuk': 'Tengkuk',
  'belakang:punggung-atas': 'Punggung atas',
  'belakang:punggung-bawah': 'Punggung bawah',
  'belakang:bokong': 'Bokong',
  'belakang:lengan-kanan': 'Lengan kanan',
  'belakang:lengan-kiri': 'Lengan kiri',
  'belakang:tungkai-kanan': 'Tungkai kanan',
  'belakang:tungkai-kiri': 'Tungkai kiri',
};

const VIEW_LABEL: Record<BodyView, string> = { depan: 'Depan', belakang: 'Belakang' };
const LEG_SEGMENTS = ['paha', 'tungkai', 'kaki'] as const;

const labelOf = (id: string): string => BODY_MAP_LABELS[id] ?? id;

/** `Paha kanan` → `Paha`, supaya kedua sisi bisa digabung jadi satu lokasi. */
const baseLabelOf = (id: string): string =>
  labelOf(id)
    .replace(/\s+(kanan|kiri)$/i, '')
    .trim();

export interface BodyMapGroup {
  label: string;
  ids: string[];
}

/**
 * Lokasi lesi dikelompokkan per tampak tubuh. Bila sisi kanan dan kiri sama-sama
 * ditandai, keduanya menjadi satu lokasi (mis. `Kaki`), bukan dua entri terpisah.
 */
export const bodyMapGroups = (ids: string[]): BodyMapGroup[] => {
  const groups: BodyMapGroup[] = [];

  (['depan', 'belakang'] as BodyView[]).forEach((view) => {
    const entries = ids.filter((id) => id.startsWith(`${view}:`));
    if (entries.length === 0) return;

    const remaining = new Set(entries);
    const parts: BodyMapGroup[] = [];

    // Seluruh tungkai kanan & kiri ditandai: cukup satu lokasi "Kaki".
    const wholeLeg = LEG_SEGMENTS.every(
      (segment) =>
        remaining.has(`${view}:${segment}-kanan`) && remaining.has(`${view}:${segment}-kiri`),
    );
    if (wholeLeg) {
      const legIds = LEG_SEGMENTS.flatMap((segment) => [
        `${view}:${segment}-kanan`,
        `${view}:${segment}-kiri`,
      ]);
      legIds.forEach((id) => remaining.delete(id));
      parts.push({ label: 'Kaki', ids: legIds });
    }

    // Sisi kanan dan kiri pada bagian yang sama digabung menjadi satu lokasi.
    Array.from(remaining).forEach((id) => {
      if (!remaining.has(id)) return;
      const pair = id.endsWith('-kanan')
        ? id.replace(/-kanan$/, '-kiri')
        : id.endsWith('-kiri')
          ? id.replace(/-kiri$/, '-kanan')
          : null;
      if (pair && remaining.has(pair)) {
        remaining.delete(id);
        remaining.delete(pair);
        parts.push({ label: baseLabelOf(id), ids: [id, pair] });
        return;
      }
      remaining.delete(id);
      parts.push({ label: labelOf(id), ids: [id] });
    });

    groups.push(...parts.map((part) => ({ ...part, label: `${VIEW_LABEL[view]}: ${part.label}` })));
  });

  return groups;
};

/** Ringkasan teks lokasi lesi untuk cetak rekam medis. */
export const describeBodyMap = (ids: string[]): string =>
  bodyMapGroups(ids)
    .map((group) => group.label)
    .join(', ');

interface FigureProps {
  view: BodyView;
  value: string[];
  onToggle?: (id: string) => void;
  className?: string;
}

/** Siluet tubuh yang sama dipakai untuk input interaktif dan cetak rekam medis. */
export function BodyFigure({
  view,
  value,
  onToggle,
  className = 'mx-auto h-[300px] w-auto',
}: FigureProps) {
  const zoneClass = (id: string) =>
    onToggle
      ? `cursor-pointer transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${
          value.includes(id) ? 'fill-brand/30 stroke-brand' : 'fill-transparent stroke-transparent hover:fill-brand/15'
        }`
      : value.includes(id)
        ? 'fill-brand/30 stroke-brand'
        : 'fill-transparent stroke-transparent';

  const zoneProps = (id: string) => ({
    role: onToggle ? ('button' as const) : undefined,
    tabIndex: onToggle ? 0 : undefined,
    'aria-pressed': onToggle ? value.includes(id) : undefined,
    'aria-label': BODY_MAP_LABELS[id],
    onClick: onToggle ? () => onToggle(id) : undefined,
    onKeyDown: onToggle
      ? (event: React.KeyboardEvent<SVGElement>) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onToggle(id);
          }
        }
      : undefined,
    className: zoneClass(id),
    strokeWidth: 1,
  });

  return (
    <svg
      viewBox="0 0 200 320"
      className={className}
      aria-label="Peta lokasi lesi"
      role={onToggle ? 'group' : 'img'}
    >
      <g className="fill-surface stroke-border" strokeWidth={1.2}>
        <circle cx="100" cy="34" r="20" />
        <rect x="92" y="54" width="16" height="12" rx="3" />
        <path d="M64 66 Q100 56 136 66 L130 150 Q100 158 70 150 Z" />
        <path d="M64 68 L48 126 L56 128 L72 78 Z" />
        <path d="M48 126 L56 128 L44 178 L36 176 Z" />
        <circle cx="38" cy="186" r="8" />
        <path d="M136 68 L152 126 L144 128 L128 78 Z" />
        <path d="M152 126 L144 128 L156 178 L164 176 Z" />
        <circle cx="162" cy="186" r="8" />
        <path d="M78 150 L72 226 L86 228 L94 155 Z" />
        <path d="M72 226 L86 228 L80 292 L66 290 Z" />
        <ellipse cx="72" cy="300" rx="12" ry="7" />
        <path d="M122 150 L128 226 L114 228 L106 155 Z" />
        <path d="M128 226 L114 228 L120 292 L134 290 Z" />
        <ellipse cx="128" cy="300" rx="12" ry="7" />
      </g>

      {view === 'depan' ? (
        <g>
          <circle cx="100" cy="34" r="20" {...zoneProps('depan:kepala')}>
            <title>Kepala &amp; wajah</title>
          </circle>
          <rect x="92" y="54" width="16" height="12" rx="3" {...zoneProps('depan:leher')}>
            <title>Leher</title>
          </rect>
          <path d="M64 66 Q100 56 136 66 L133 105 Q100 112 67 105 Z" {...zoneProps('depan:dada')}>
            <title>Dada</title>
          </path>
          <path d="M67 105 Q100 112 133 105 L130 150 Q100 158 70 150 Z" {...zoneProps('depan:perut')}>
            <title>Perut</title>
          </path>
          <rect x="90" y="146" width="20" height="12" rx="3" {...zoneProps('depan:genital')}>
            <title>Genital / perianal</title>
          </rect>
          <path d="M64 68 L48 126 L56 128 L72 78 Z" {...zoneProps('depan:lengan-atas-kanan')}>
            <title>Lengan atas kanan</title>
          </path>
          <path d="M48 126 L56 128 L44 178 L36 176 Z" {...zoneProps('depan:lengan-bawah-kanan')}>
            <title>Lengan bawah kanan</title>
          </path>
          <circle cx="38" cy="186" r="8" {...zoneProps('depan:tangan-kanan')}>
            <title>Tangan kanan</title>
          </circle>
          <path d="M136 68 L152 126 L144 128 L128 78 Z" {...zoneProps('depan:lengan-atas-kiri')}>
            <title>Lengan atas kiri</title>
          </path>
          <path d="M152 126 L144 128 L156 178 L164 176 Z" {...zoneProps('depan:lengan-bawah-kiri')}>
            <title>Lengan bawah kiri</title>
          </path>
          <circle cx="162" cy="186" r="8" {...zoneProps('depan:tangan-kiri')}>
            <title>Tangan kiri</title>
          </circle>
          <path d="M78 150 L72 226 L86 228 L94 155 Z" {...zoneProps('depan:paha-kanan')}>
            <title>Paha kanan</title>
          </path>
          <path d="M72 226 L86 228 L80 292 L66 290 Z" {...zoneProps('depan:tungkai-kanan')}>
            <title>Tungkai kanan</title>
          </path>
          <ellipse cx="72" cy="300" rx="12" ry="7" {...zoneProps('depan:kaki-kanan')}>
            <title>Kaki kanan</title>
          </ellipse>
          <path d="M122 150 L128 226 L114 228 L106 155 Z" {...zoneProps('depan:paha-kiri')}>
            <title>Paha kiri</title>
          </path>
          <path d="M128 226 L114 228 L120 292 L134 290 Z" {...zoneProps('depan:tungkai-kiri')}>
            <title>Tungkai kiri</title>
          </path>
          <ellipse cx="128" cy="300" rx="12" ry="7" {...zoneProps('depan:kaki-kiri')}>
            <title>Kaki kiri</title>
          </ellipse>
        </g>
      ) : (
        <g>
          <circle cx="100" cy="34" r="20" {...zoneProps('belakang:kepala')}>
            <title>Kepala belakang</title>
          </circle>
          <rect x="92" y="54" width="16" height="12" rx="3" {...zoneProps('belakang:tengkuk')}>
            <title>Tengkuk</title>
          </rect>
          <path d="M64 66 Q100 56 136 66 L133 105 Q100 112 67 105 Z" {...zoneProps('belakang:punggung-atas')}>
            <title>Punggung atas</title>
          </path>
          <path d="M67 105 Q100 112 133 105 L130 150 Q100 158 70 150 Z" {...zoneProps('belakang:punggung-bawah')}>
            <title>Punggung bawah</title>
          </path>
          <ellipse cx="88" cy="148" rx="14" ry="8" {...zoneProps('belakang:bokong')}>
            <title>Bokong</title>
          </ellipse>
          <ellipse cx="112" cy="148" rx="14" ry="8" {...zoneProps('belakang:bokong')}>
            <title>Bokong</title>
          </ellipse>
          <path d="M64 68 L48 126 L56 128 L72 78 Z" {...zoneProps('belakang:lengan-kanan')}>
            <title>Lengan kanan</title>
          </path>
          <path d="M48 126 L56 128 L44 178 L36 176 Z" {...zoneProps('belakang:lengan-kanan')}>
            <title>Lengan kanan</title>
          </path>
          <path d="M136 68 L152 126 L144 128 L128 78 Z" {...zoneProps('belakang:lengan-kiri')}>
            <title>Lengan kiri</title>
          </path>
          <path d="M152 126 L144 128 L156 178 L164 176 Z" {...zoneProps('belakang:lengan-kiri')}>
            <title>Lengan kiri</title>
          </path>
          <path d="M78 150 L72 226 L86 228 L94 155 Z" {...zoneProps('belakang:tungkai-kanan')}>
            <title>Tungkai kanan</title>
          </path>
          <path d="M72 226 L86 228 L80 292 L66 290 Z" {...zoneProps('belakang:tungkai-kanan')}>
            <title>Tungkai kanan</title>
          </path>
          <path d="M122 150 L128 226 L114 228 L106 155 Z" {...zoneProps('belakang:tungkai-kiri')}>
            <title>Tungkai kiri</title>
          </path>
          <path d="M128 226 L114 228 L120 292 L134 290 Z" {...zoneProps('belakang:tungkai-kiri')}>
            <title>Tungkai kiri</title>
          </path>
        </g>
      )}
    </svg>
  );
}

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
}

export default function BodyMap({ value, onChange }: Props) {
  const [view, setView] = useState<BodyView>('depan');

  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  };

  return (
    <div className="space-y-3">
      <Segmented
        ariaLabel="Tampak peta tubuh"
        value={view}
        onChange={(next) => setView(next === 'belakang' ? 'belakang' : 'depan')}
        options={VIEW_OPTIONS}
      />

      <div className="rounded-md border border-border bg-surface-alt p-3">
        <BodyFigure view={view} value={value} onToggle={toggle} />
        <div className="mx-auto mt-2 max-w-[420px] rounded-sm bg-surface px-3 py-2 text-center">
          <p className="text-[12.5px] font-medium leading-relaxed text-ink">
            Klik area tubuh untuk menandai lokasi lesi.
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
            Centang kanan dan kiri untuk kedua sisi; seluruh tungkai kanan &amp; kiri ditandai
            menjadi satu lokasi “Kaki”.
          </p>
        </div>
      </div>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {bodyMapGroups(value).map((group) => (
            <button
              key={group.label}
              type="button"
              onClick={() => onChange(value.filter((id) => !group.ids.includes(id)))}
              className="inline-flex items-center gap-1 rounded-sm border border-border bg-sand px-2 py-1 text-[12px] font-medium leading-relaxed text-sand-ink hover:bg-sand/80"
              aria-label={`Hapus tanda ${group.label}`}
            >
              {group.label}
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
