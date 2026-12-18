import { ZoomIn } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';

interface Props {
  src: string;
  filename?: string;
  onClick: () => void;
  className?: string;
  imgClassName?: string;
  ariaLabel?: string;
}

/** Thumbnail foto klinis dengan indikator zoom yang konsisten di semua halaman. */
export default function ClinicalPhotoThumb({
  src,
  filename,
  onClick,
  className = '',
  imgClassName = '',
  ariaLabel,
}: Props) {
  const { t } = useI18n();
  const label = ariaLabel ?? t('clinicalPhoto.open', { name: filename || t('clinicalPhoto.label') });
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={t('clinicalPhoto.openHint')}
      className={`group relative block cursor-zoom-in overflow-hidden rounded-sm bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${className}`}
    >
      <img
        src={src}
        alt={filename ?? ''}
        draggable={false}
        className={`object-cover transition-transform duration-150 ease-out group-hover:scale-[1.02] ${imgClassName}`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border bg-surface/95 text-brand opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <ZoomIn size={12} strokeWidth={1.9} />
      </span>
    </button>
  );
}
