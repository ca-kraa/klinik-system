import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ImageOff,
  Maximize2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '../../../lib/i18n';

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

type LoadStatus = 'loading' | 'ready' | 'error';

interface Props {
  src: string;
  name?: string;
  alt: string;
}

/** Foto resep dengan loading khusus, lightbox zoom, dan rotasi 90°. */
export default function PrescriptionPhotoViewer({ src, name, alt }: Props) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [open, setOpen] = useState(false);
  const [viewerStatus, setViewerStatus] = useState<LoadStatus>('loading');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    setAttempt(0);
    setStatus('loading');
    setViewerStatus('loading');
    setOpen(false);
    setZoom(1);
    setRotation(0);
  }, [src]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const retry = () => {
    setAttempt((value) => value + 1);
    setStatus('loading');
    setViewerStatus('loading');
  };

  const openViewer = () => {
    setZoom(1);
    setRotation(0);
    setViewerStatus('loading');
    setOpen(true);
  };

  const zoomBy = (delta: number) =>
    setZoom((value) =>
      Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((value + delta) * 100) / 100)),
    );

  const rotateBy = (delta: number) =>
    setRotation((value) => (value + delta + 360) % 360);

  const controlButton =
    'inline-flex h-9 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface';

  const loadingBlock = (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="relative flex min-h-[240px] w-full flex-col items-center justify-center gap-2 overflow-hidden bg-surface-alt px-4 py-12"
    >
      <span
        className="upload-scan pointer-events-none absolute inset-x-0 top-0 h-16 border-b border-brand/25 bg-sand"
        aria-hidden="true"
      />
      <ScanLine size={22} strokeWidth={1.6} className="relative text-brand" aria-hidden="true" />
      <span className="relative text-[12px] font-medium text-muted">
        {t('register.rxPhotoLoading')}
      </span>
    </div>
  );

  const errorBlock = (
    <div
      role="alert"
      className="flex min-h-[220px] w-full flex-col items-center justify-center gap-2 bg-surface-alt px-4 py-10 text-center"
    >
      <ImageOff size={22} strokeWidth={1.6} className="text-muted" aria-hidden="true" />
      <p className="text-[12px] font-medium text-ink">{t('register.rxPhotoError')}</p>
      <button type="button" onClick={retry} className={controlButton}>
        <RefreshCw size={12} strokeWidth={1.8} aria-hidden="true" />
        {t('register.rxPhotoRetry')}
      </button>
    </div>
  );

  return (
    <>
      <div className="overflow-hidden rounded-sm border border-border bg-surface">
        <div className="relative flex min-h-[240px] items-center justify-center bg-surface-alt">
          <img
            key={`${src}-${attempt}`}
            src={src}
            alt={alt}
            onLoad={() => setStatus('ready')}
            onError={() => setStatus('error')}
            className={
              status === 'ready'
                ? 'max-h-[420px] w-full object-contain'
                : 'pointer-events-none absolute h-0 w-0 opacity-0'
            }
          />
          {status === 'loading' && loadingBlock}
          {status === 'error' && errorBlock}
          {status === 'ready' && (
            <button
              type="button"
              onClick={openViewer}
              aria-label={t('register.rxPhotoZoom')}
              className="group absolute inset-0 cursor-zoom-in focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
            >
              <span className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface px-2 py-1 text-[10px] font-medium text-ink shadow-hairline transition-colors group-hover:bg-sand">
                <Maximize2 size={11} strokeWidth={1.9} className="text-brand" aria-hidden="true" />
                {t('register.rxPhotoZoomHint')}
              </span>
            </button>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-2.5 py-2">
          <p className="min-w-0 truncate text-[10px] text-muted">{name}</p>
          {status === 'ready' && (
            <button
              type="button"
              onClick={openViewer}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-sm px-1.5 py-1 text-[10px] font-medium text-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Maximize2 size={11} strokeWidth={1.9} aria-hidden="true" />
              {t('register.rxPhotoZoom')}
            </button>
          )}
        </div>
      </div>

      {open &&
        createPortal(
          <div
            className="anim-fade fixed inset-0 z-[90] flex flex-col bg-ink/85 p-3 sm:p-5"
            role="dialog"
            aria-modal="true"
            aria-label={t('register.rxPhotoViewer')}
            onClick={() => setOpen(false)}
          >
            <div
              className="anim-scale flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-md border border-border bg-surface shadow-hairline"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2.5 sm:px-4">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium text-ink">
                    {name || t('register.rxPhotoViewer')}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted">
                    {t('register.rxPhotoZoomHint')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t('register.rxPhotoClose')}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  <X size={16} strokeWidth={1.9} aria-hidden="true" />
                </button>
              </div>

              <div className="scroll-slim relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-surface-alt p-3 sm:p-6">
                <img
                  key={`viewer-${src}-${attempt}`}
                  src={src}
                  alt={alt}
                  onLoad={() => setViewerStatus('ready')}
                  onError={() => setViewerStatus('error')}
                  onDoubleClick={() => setZoom((value) => (value > 1 ? 1 : 2))}
                  draggable={false}
                  style={{
                    transform: `scale(${zoom}) rotate(${rotation}deg)`,
                  }}
                  className={`max-h-[58vh] max-w-full origin-center object-contain transition-transform duration-200 select-none ${
                    viewerStatus === 'ready' ? 'opacity-100' : 'pointer-events-none absolute h-0 w-0 opacity-0'
                  }`}
                />
                {viewerStatus === 'loading' && loadingBlock}
                {viewerStatus === 'error' && errorBlock}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-border bg-surface px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => zoomBy(-ZOOM_STEP)}
                  disabled={zoom <= MIN_ZOOM}
                  aria-label={t('register.rxPhotoZoomOut')}
                  title={t('register.rxPhotoZoomOut')}
                  className={controlButton}
                >
                  <ZoomOut size={14} strokeWidth={1.8} aria-hidden="true" />
                </button>
                <span className="inline-flex h-9 min-w-[56px] items-center justify-center rounded-sm bg-surface-alt px-2 font-mono text-[11px] tabular-nums text-muted">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => zoomBy(ZOOM_STEP)}
                  disabled={zoom >= MAX_ZOOM}
                  aria-label={t('register.rxPhotoZoomIn')}
                  title={t('register.rxPhotoZoomIn')}
                  className={controlButton}
                >
                  <ZoomIn size={14} strokeWidth={1.8} aria-hidden="true" />
                </button>
                <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => rotateBy(-90)}
                  aria-label={t('register.rxPhotoRotateLeft')}
                  title={t('register.rxPhotoRotateLeft')}
                  className={controlButton}
                >
                  <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span className="hidden sm:inline">{t('register.rxPhotoRotateLeft')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => rotateBy(90)}
                  aria-label={t('register.rxPhotoRotateRight')}
                  title={t('register.rxPhotoRotateRight')}
                  className={controlButton}
                >
                  <RotateCw size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span className="hidden sm:inline">{t('register.rxPhotoRotateRight')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setRotation(0);
                  }}
                  className={controlButton}
                >
                  <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
                  <span className="hidden sm:inline">{t('register.rxPhotoReset')}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
