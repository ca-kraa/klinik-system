import { useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from 'react';
import ClinicalPhotoLightbox from '../../ui/react/ClinicalPhotoLightbox';
import type { ClinicalPhotoItem } from '../../../lib/clinicalPhotos';
import { useI18n } from '../../../lib/i18n';

interface Props {
  html: string;
  photos: ClinicalPhotoItem[];
  title: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Pratinjau dokumen rekam medis. Foto di dalam iframe tetap memakai template
 * yang sama dengan cetak/PDF, tetapi klik/keyboard pada kartu foto membuka
 * lightbox di jendela induk.
 */
export default function RecordPreviewFrame({ html, photos, title, className = '', style }: Props) {
  const { t } = useI18n();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    },
    [],
  );

  const handleLoad = (event: SyntheticEvent<HTMLIFrameElement>) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    const doc = event.currentTarget.contentDocument;
    if (!doc) return;
    const figures = Array.from(doc.querySelectorAll<HTMLElement>('.photo-item'));
    const removers: Array<() => void> = [];
    figures.forEach((figure, index) => {
      const photo = photos[index];
      if (!photo || index >= photos.length) return;
      figure.setAttribute('role', 'button');
      figure.setAttribute('tabindex', '0');
      figure.setAttribute('aria-label', t('clinicalPhoto.open', { name: photo.filename || t('clinicalPhoto.label') }));
      figure.style.cursor = 'zoom-in';
      const open = () => {
        figure.focus({ preventScroll: true });
        setOpenIndex(index);
      };
      const onKeyDown = (keyboardEvent: KeyboardEvent) => {
        if (keyboardEvent.key === 'Enter' || keyboardEvent.key === ' ') {
          keyboardEvent.preventDefault();
          open();
        }
      };
      figure.addEventListener('click', open);
      figure.addEventListener('keydown', onKeyDown);
      removers.push(() => {
        figure.removeEventListener('click', open);
        figure.removeEventListener('keydown', onKeyDown);
      });
    });
    cleanupRef.current = () => removers.forEach((remove) => remove());
  };

  return (
    <>
      <iframe
        title={title}
        srcDoc={html}
        onLoad={handleLoad}
        className={className}
        style={style}
      />
      <ClinicalPhotoLightbox
        photos={photos}
        initialIndex={openIndex ?? 0}
        open={openIndex !== null}
        onClose={() => setOpenIndex(null)}
      />
    </>
  );
}
