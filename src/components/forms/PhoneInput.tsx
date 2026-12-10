import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import IntlTelInput, { type IntlTelInputRef } from 'intl-tel-input/react';
import type { Iso2 } from 'intl-tel-input/data';
import 'intl-tel-input/styles';
import { detectCountryCode } from '../../lib/phoneLocale';
import { nationalDigits, nationalLengthRange } from '../../lib/phoneLengths';
import { useI18n } from '../../lib/i18n';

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
  /**
   * Negara bawaan klinik. Kosongkan ("") hanya bila klinik tidak punya
   * negara bawaan, agar locale perangkat dipakai lalu jatuh ke `id`.
   */
  defaultCountry?: Iso2 | '';
  showPreview?: boolean;
  compact?: boolean;
  className?: string;
  autoComplete?: string;
  /** Label aksesibel bila label visual dirender di luar komponen. */
  ariaLabel?: string;
}

/**
 * Input telepon internasional berbasis intl-tel-input. Nilai yang dikirim ke
 * pemanggil selalu E.164; negara terdeteksi otomatis (nomor tersimpan → default
 * klinik → locale perangkat → Indonesia) sehingga pengguna tidak perlu memilih
 * negara untuk nomor lokal.
 *
 * Catatan performa: komponen ini wajib dirender sekali per field form. Jangan
 * menginisialisasi ulang `intl-tel-input` di setiap render — semua callback ke
 * pustaka dibuat stabil (`useCallback`) agar effect internalnya tidak
 * berlangganan ulang dan memicu loop `onChange` → render → `onChange`.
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
  const { t } = useI18n();
  const ref = useRef<IntlTelInputRef>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Sidik jari hasil terakhir yang sudah dikirim ke form induk.
  const lastEmitted = useRef<string | null>(null);

  // Nomor tersimpan dideteksi intl-tel-input dari awalan +62/+65/… saat init;
  // `defaultCountry` hanya dipakai bila nomor belum ada.
  const initialCountry = useMemo<Iso2>(() => {
    // 1) Nomor tersimpan: intl-tel-input membaca awalannya saat init.
    // 2) Negara bawaan klinik.
    if (defaultCountry) return defaultCountry;
    // 3) Locale perangkat, lalu 4) Indonesia.
    if (typeof navigator === 'undefined') return 'id';
    const detected = detectCountryCode();
    return (detected || 'id') as Iso2;
  }, [defaultCountry]);

  const [country, setCountry] = useState<Iso2>(initialCountry);
  const [valid, setValid] = useState(false);
  const [digits, setDigits] = useState(() => nationalDigits(value ?? '').length);
  const [touched, setTouched] = useState(false);
  const inputId = `phone-${name}`;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const range = useMemo(() => nationalLengthRange(country), [country]);

  // Stabil: identitas fungsi tidak berubah antar render sehingga effect di
  // dalam komponen intl-tel-input tidak dipasang ulang tiap ketikan.
  const emit = useCallback(() => {
    const instance = ref.current?.getInstance();
    if (!instance) return;
    const number = instance.getNumber() ?? '';
    const selected = instance.getSelectedCountryData();
    const isValid = Boolean(number && instance.isValidNumber());
    const nationalNumber = ref.current?.getInput()?.value ?? '';
    const signature = `${number}|${isValid}|${selected?.iso2 ?? ''}|${nationalNumber}`;

    setValid((prev) => (prev === isValid ? prev : isValid));
    setDigits((prev) => (prev === nationalDigits(nationalNumber).length ? prev : nationalDigits(nationalNumber).length));
    if (selected?.iso2) {
      setCountry((prev) => (prev === selected.iso2 ? prev : (selected.iso2 as Iso2)));
    }
    if (lastEmitted.current === signature) return;
    lastEmitted.current = signature;
    onChangeRef.current(number || null, {
      isValid,
      country: selected?.iso2,
      nationalNumber,
    });
  }, []);

  const noop = useCallback(() => {}, []);

  // Sinkronkan nilai eksternal (mis. formulir direset atau pasien berganti).
  // Saat input sedang difokus, biarkan pengguna mengetik tanpa gangguan kursor.
  useEffect(() => {
    const instance = ref.current?.getInstance();
    const input = ref.current?.getInput();
    if (!instance) return;
    if (input && document.activeElement === input) return;
    const current = instance.getNumber() ?? '';
    if ((value ?? '') === current) return;
    instance.setNumber(value ?? '');
  }, [value]);

  // Cegah digit melebihi panjang maksimum negara terpilih. Country picker
  // dibuka dengan mengklik bendera (lihat CSS .iti__selected-country).
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || !range) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.length !== 1 || !/\d/.test(event.key)) return;
    const input = event.currentTarget;
    const selection = input.selectionStart !== input.selectionEnd;
    if (!selection && nationalDigits(input.value).length >= range.max) event.preventDefault();
  };

  const tooShort = digits > 0 && range !== null && digits < range.min;
  const shownError = tooShort && (touched || error) ? t('phone.tooShort') : error || '';
  const hint = range
    ? digits > 0
      ? t('phone.count', { count: digits, max: range.max })
      : t('phone.range', { min: range.min, max: range.max })
    : '';

  const height = compact ? 'h-9 text-[12px]' : 'h-11 text-sm';

  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        {label ? (
          <span className="block text-[13px] font-medium text-ink">
            {label}
            {required && (
              <span className="ml-0.5 text-danger-ink" aria-hidden="true">
                *
              </span>
            )}
          </span>
        ) : (
          <span />
        )}
      </div>
      <IntlTelInput
        ref={ref}
        initialValue={value ?? ''}
        onChangeNumber={emit}
        onChangeCountry={noop}
        onChangeErrorCode={noop}
        onChangeValidity={noop}
        initOptions={{
          initialCountry,
          separateDialCode: true,
          showFlags: true,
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
          inputMode: 'tel',
          'aria-label': ariaLabel ?? (typeof label === 'string' ? label : name),
          'aria-invalid': Boolean(shownError),
          'aria-describedby': shownError ? errorId : hint ? hintId : undefined,
          placeholder,
          autoComplete,
          onKeyDown,
          onBlur: () => setTouched(true),
          className: `${height} w-full rounded-sm border border-border bg-surface px-3 font-mono tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
            shownError ? 'border-danger-ink' : ''
          }`,
        }}
      />
      {shownError ? (
        <span id={errorId} className="mt-1 block text-[11px] text-danger-ink">
          {shownError}
        </span>
      ) : (
        hint && (
          <span id={hintId} className="mt-1 block text-[10px] tabular-nums text-muted">
            {hint}
            {showPreview && valid && value ? ` · ${value} · ${country.toUpperCase()}` : ''}
          </span>
        )
      )}
    </div>
  );
}
