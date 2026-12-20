import { useState, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';

interface PasswordInputProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  autoComplete?: string;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  className?: string;
  leading?: ReactNode;
  id?: string;
  name?: string;
  inputMode?: 'text' | 'numeric' | 'none' | 'decimal' | 'tel' | 'search' | 'email' | 'url';
  autoFocus?: boolean;
  disabled?: boolean;
  required?: boolean;
  maxLength?: number;
  minLength?: number;
}

/**
 * Input password dengan tombol mata yang benar-benar mengganti tipe input.
 * Tombol bertipe button agar tidak mengirim form dan berukuran 44px di mobile.
 */
export default function PasswordInput({
  value,
  onChange,
  onBlur,
  placeholder,
  autoComplete,
  ariaLabel,
  ariaInvalid,
  className = '',
  leading,
  id,
  name,
  inputMode,
  autoFocus,
  disabled,
  required,
  maxLength,
  minLength,
}: PasswordInputProps) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      {leading}
      <input
        id={id}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        type={visible ? 'text' : 'password'}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        inputMode={inputMode}
        autoFocus={autoFocus}
        disabled={disabled}
        required={required}
        maxLength={maxLength}
        minLength={minLength}
        style={{ paddingRight: '2.75rem' }}
        className={className}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        onMouseDown={(event) => event.preventDefault()}
        aria-label={visible ? t('login.hidePassword') : t('login.showPassword')}
        aria-pressed={visible}
        title={visible ? t('login.hidePassword') : t('login.showPassword')}
        className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-sm text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:h-8 sm:w-8"
      >
        {visible ? (
          <EyeOff size={15} strokeWidth={1.6} aria-hidden="true" />
        ) : (
          <Eye size={15} strokeWidth={1.6} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
