import { useId } from 'react';

export interface CurrencyInputProps {
  value: number | null;
  onChange: (value: number | null) => void;
  prefix?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  error?: string;
  max?: number;
  maxDigits?: number;
  className?: string;
  ariaLabel?: string;
  id?: string;
}

const MAX_DEFAULT_DIGITS = 12;

const digitsOf = (raw: string, maxDigits: number): string =>
  raw
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, maxDigits);

const formatted = (digits: string): string =>
  digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';

const defaultInputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

/** Input nominal Rupiah: menampilkan pemisah ribuan, mengirim angka polos. */
export default function CurrencyInput({
  value,
  onChange,
  prefix = 'Rp',
  disabled = false,
  required = false,
  placeholder = '0',
  error,
  max,
  maxDigits = MAX_DEFAULT_DIGITS,
  className,
  ariaLabel,
  id,
}: CurrencyInputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const digits =
    value === null || value === undefined || !Number.isFinite(Number(value))
      ? ''
      : digitsOf(String(Math.max(0, Math.round(Number(value)))), maxDigits);
  const invalid = Boolean(error);

  return (
    <div className="w-full">
      <div className="relative w-full">
        {prefix && (
          <span
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-muted"
            aria-hidden="true"
          >
            {prefix}
          </span>
        )}
        <input
          id={inputId}
          value={formatted(digits)}
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          onChange={(event) => {
            const nextDigits = digitsOf(event.target.value, maxDigits);
            if (!nextDigits) {
              onChange(null);
              return;
            }
            let next = Number(nextDigits);
            if (!Number.isFinite(next)) return;
            if (max !== undefined && next > max) next = Math.max(0, Math.floor(max));
            onChange(next);
          }}
          className={`${className ?? defaultInputClass} ${
            prefix && !(className && /\bpl-/.test(className)) ? 'pl-9' : ''
          } ${invalid ? 'border-danger-ink ring-2 ring-danger-bg' : ''}`}
        />
      </div>
      {error && (
        <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
          {error}
        </span>
      )}
    </div>
  );
}
