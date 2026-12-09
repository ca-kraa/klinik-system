import { useEffect, useRef, useState, type ReactNode } from 'react';
import IntlTelInput, { type IntlTelInputRef } from 'intl-tel-input/react';
import type { Iso2 } from 'intl-tel-input/data';
import 'intl-tel-input/styles';
import { detectCountryCode } from '../../lib/phoneLocale';

export interface PhoneMeta {
  isValid: boolean;
  country: string | undefined;
  nationalNumber: string;
}

interface Props {
  label?: ReactNode;
  name: string;
  /** E.164, mis. +6281234567890. */
  value: string | null;
  onChange: (e164: string | null, meta: PhoneMeta) => void;
  required?: boolean;
  error?: string;
  disabled?: boolean;
  placeholder?: string;
  defaultCountry?: Iso2;
  showPreview?: boolean;
  compact?: boolean;
  className?: string;
  autoComplete?: string;
  /** Label aksesibel bila label visual dirender di luar komponen. */
  ariaLabel?: string;
}

/**
 * Input telepon internasional berbasis intl-tel-input. Nilai yang dikirim ke
 * pemanggil selalu E.164; negara terdeteksi otomatis dari locale/zona waktu
 * setelah mount sehingga HTML server tetap identik dengan render pertama klien.
 */
export default function PhoneInput({
  label,
  name,
  value,
  onChange,
  required = false,
  error,
  disabled = false,
  placeholder,
  defaultCountry = 'id',
  showPreview = true,
  compact = false,
  className = '',
  autoComplete = 'tel',
  ariaLabel,
}: Props) {
  const ref = useRef<IntlTelInputRef>(null);
  const [country, setCountry] = useState(defaultCountry);
  const [valid, setValid] = useState(false);
  const [detected, setDetected] = useState(false);
  const inputId = `phone-${name}`;
  const errorId = `${inputId}-error`;

  const emit = () => {
    const instance = ref.current?.getInstance();
    const number = instance?.getNumber() ?? '';
    const isValid = Boolean(number && instance?.isValidNumber());
    const selected = instance?.getSelectedCountryData();
    const nationalNumber = ref.current?.getInput()?.value ?? '';
    setValid(isValid);
    if (selected?.iso2) setCountry(selected.iso2);
    onChange(number || null, {
      isValid,
      country: selected?.iso2,
      nationalNumber,
    });
  };

  // Deteksi locale hanya setelah mount agar tidak ada perbedaan SSR/klien.
  useEffect(() => {
    if (detected) return;
    setDetected(true);
    const instance = ref.current?.getInstance();
    if (!instance || value) return;
    const next = detectCountryCode() as Iso2;
    if (next && next !== instance.getSelectedCountryData().iso2) {
      instance.setCountry(next);
    }
  }, [detected, value]);

  // Sinkronkan nilai eksternal (mis. formulir direset atau pasien berganti).
  useEffect(() => {
    const instance = ref.current?.getInstance();
    if (!instance) return;
    const current = instance.getNumber();
    if (value && current !== value) instance.setNumber(value);
    if (!value && current) instance.setNumber('');
  }, [value]);

  const height = compact ? 'h-9 text-[12px]' : 'h-11 text-sm';

  return (
    <div className={`min-w-0 ${className}`}>
      {label && (
        <span className="mb-1.5 block text-[13px] font-medium text-ink">
          {label}
          {required && (
            <span className="ml-0.5 text-danger-ink" aria-hidden="true">
              *
            </span>
          )}
        </span>
      )}
      <IntlTelInput
        ref={ref}
        initialValue={value ?? ''}
        onChangeNumber={emit}
        onChangeCountry={() => emit()}
        onChangeErrorCode={() => emit()}
        initOptions={{
          initialCountry: defaultCountry,
          separateDialCode: true,
          formatAsYouType: true,
          formatOnDisplay: true,
          autoPlaceholder: 'polite',
          countryOrder: ['id', 'sg', 'my'],
          // Utils dimuat hanya di klien; bundle withUtils memakai `self` dan
          // gagal saat prerender statis.
          loadUtils: () => import('intl-tel-input/utils'),
        }}
        disabled={disabled}
        inputProps={{
          id: inputId,
          name,
          'aria-label': ariaLabel ?? (typeof label === 'string' ? label : name),
          'aria-invalid': Boolean(error),
          'aria-describedby': error ? errorId : undefined,
          placeholder,
          autoComplete,
          className: `${height} w-full rounded-sm border border-border bg-surface px-3 font-mono tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
            error ? 'border-danger-ink' : ''
          }`,
        }}
      />
      {error ? (
        <span id={errorId} className="mt-1 block text-[11px] text-danger-ink">
          {error}
        </span>
      ) : (
        showPreview &&
        valid &&
        value && (
          <span className="mt-1 block font-mono text-[10px] tabular-nums text-muted">
            {value} · {country.toUpperCase()}
          </span>
        )
      )}
    </div>
  );
}
