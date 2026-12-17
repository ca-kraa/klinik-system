import { useId, useState } from 'react';
import { AlertTriangle, Plus, X } from 'lucide-react';

interface AllergyEditorProps {
  value: string[];
  onChange: (next: string[]) => void;
  /** Teks bantuan kecil di bawah input. */
  hint?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** Tampilkan label bawaan di atas field. */
  label?: string;
}

/**
 * Editor alergi berbasis chip. Dipakai bersama oleh halaman dokter dan formulir
 * rekam medis agar polanya sama: tulis alergi, tekan Enter untuk menambah,
 * chip bisa dihapus satu per satu.
 */
export default function AllergyEditor({
  value,
  onChange,
  hint = 'Setiap Enter menambah satu alergi ke daftar.',
  placeholder = 'Tulis alergi, tekan Enter untuk menambah',
  autoFocus = false,
  label,
}: AllergyEditorProps) {
  const [draft, setDraft] = useState('');
  const inputId = useId();

  const stage = () => {
    const next = draft
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (next.length === 0) return;
    onChange(Array.from(new Set([...value, ...next])));
    setDraft('');
  };

  return (
    <div>
      {label && (
        <label
          htmlFor={inputId}
          className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-ink"
        >
          <AlertTriangle size={12} strokeWidth={2} className="shrink-0 text-danger-ink" aria-hidden="true" />
          {label}
        </label>
      )}
      <div className="rounded-md border border-border bg-bg p-2.5">
        {value.length === 0 ? (
          <p className="text-xs text-muted">Belum ada alergi. Tulis di bawah lalu tekan Enter.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {value.map((allergy) => (
              <li
                key={allergy}
                className="inline-flex items-center gap-1 rounded-full bg-danger-bg py-1 pl-2.5 pr-1 text-xs font-medium text-danger-ink"
              >
                <span>{allergy}</span>
                <button
                  type="button"
                  onClick={() => onChange(value.filter((item) => item !== allergy))}
                  aria-label={`Hapus alergi ${allergy}`}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-danger-ink transition-colors hover:bg-danger-ink/10 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
                >
                  <X size={12} strokeWidth={2.4} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            stage();
          }}
          className="mt-2 flex gap-2"
        >
          <input
            id={inputId}
            autoFocus={autoFocus}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={placeholder}
            aria-label="Tambah alergi"
            className="h-8 min-w-0 flex-1 rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt"
          />
          <button
            type="submit"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <Plus size={11} strokeWidth={2} aria-hidden="true" />
            Tambah
          </button>
        </form>
        {hint && <p className="mt-1.5 text-[10px] leading-relaxed text-muted">{hint}</p>}
      </div>
    </div>
  );
}
