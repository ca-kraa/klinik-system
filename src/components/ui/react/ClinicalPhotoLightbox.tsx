import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { lockBodyScroll } from '../../../lib/scrollLock';

export interface ClinicalPhotoLightboxPhoto {
  id: string;
  /** URL media terautentikasi (mis. /api/media/...) atau data URL. */
  url: string;
  filename?: string;
  caption?: string;
}

interface ClinicalPhotoLightboxProps {
  photos: ClinicalPhotoLightboxPhoto[];
  initialIndex?: number;
  open: boolean;
  onClose: () => void;
}

const EXIT_MS = 220;
const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.25;
const DRAG_THRESHOLD = 6;
const SWIPE_THRESHOLD = 48;
const DOUBLE_TAP_MS = 300;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const distanceBetween = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Lightbox foto klinis yang bisa dipakai ulang: zoom (tombol, roda, cubit),
 * geser saat zoom, navigasi keyboard/swipe, caption file, dan focus trap.
 */
export default function ClinicalPhotoLightbox({
  photos,
  initialIndex = 0,
  open,
  onClose,
}: ClinicalPhotoLightboxProps) {
  const { t } = useI18n();
  const total = photos.length;
  const safeInitial = total > 0 ? clamp(initialIndex, 0, total - 1) : 0;
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(safeInitial);
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [imageState, setImageState] = useState<'loading' | 'ready' | 'error'>('loading');

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    mode: 'pan' | 'pinch' | 'swipe' | null;
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startZoom: number;
    startDistance: number;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef(0);
  const lastToggleRef = useRef(0);

  const photo = photos[index];

  const clampPan = useCallback((x: number, y: number, nextZoom: number) => {
    const viewport = viewportRef.current;
    const maxX = viewport ? Math.max(0, (viewport.clientWidth * (nextZoom - 1)) / 2) : 0;
    const maxY = viewport ? Math.max(0, (viewport.clientHeight * (nextZoom - 1)) / 2) : 0;
    return { x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) };
  }, []);

  const changeZoom = useCallback(
    (next: number) => {
      const value = clamp(Math.round(next * 100) / 100, MIN_ZOOM, MAX_ZOOM);
      setZoom(value);
      if (value <= MIN_ZOOM) setPan({ x: 0, y: 0 });
      else setPan((current) => clampPan(current.x, current.y, value));
    },
    [clampPan],
  );

  const resetZoom = useCallback(() => {
    setZoom(MIN_ZOOM);
    setPan({ x: 0, y: 0 });
    setDragging(false);
  }, []);

  const toggleZoom = useCallback(() => {
    const now = Date.now();
    if (now - lastToggleRef.current < 320) return;
    lastToggleRef.current = now;
    setZoom((value) => {
      const next = value > MIN_ZOOM ? MIN_ZOOM : 2;
      if (next <= MIN_ZOOM) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const goTo = useCallback(
    (delta: number) => {
      if (total <= 1) return;
      setIndex((current) => {
        const next = clamp(current + delta, 0, total - 1);
        return next;
      });
    },
    [total],
  );

  // Siklus buka/tutup: elemen tetap terpasang selama animasi keluar.
  useEffect(() => {
    if (open) {
      setMounted(true);
      setIndex(safeInitial);
      setZoom(MIN_ZOOM);
      setPan({ x: 0, y: 0 });
      setImageState('loading');
      setDragging(false);
      const frame = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
    // initialIndex hanya dipakai saat lightbox dibuka kembali.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const trigger = triggerRef.current;
      if (trigger && trigger.isConnected) {
        window.requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  useEffect(() => {
    if (!open || !visible) return;
    closeRef.current?.focus({ preventScroll: true });
  }, [open, visible]);

  useEffect(() => {
    setZoom(MIN_ZOOM);
    setPan({ x: 0, y: 0 });
    setImageState('loading');
    setDragging(false);
  }, [index]);

  // Escape, panah, dan Tab ditangani lebih dulu agar modal di bawahnya tidak ikut tertutup.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        goTo(-1);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        goTo(1);
        return;
      }
      if (event.key === 'Tab') {
        const root = rootRef.current;
        if (!root) return;
        const focusable = Array.from(
          root.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((element) => element.offsetParent !== null || element === document.activeElement);
        if (focusable.length === 0) {
          event.preventDefault();
          root.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === root)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open, goTo, onClose]);

  // Zoom dengan scroll wheel/trackpad (termasuk pinch yang mengirim event wheel + ctrlKey).
  useEffect(() => {
    if (!open || !mounted) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const delta = -event.deltaY * unit;
      const factor = Math.exp(delta * 0.0022);
      setZoom((current) => {
        const next = clamp(Math.round(current * factor * 100) / 100, MIN_ZOOM, MAX_ZOOM);
        if (next <= MIN_ZOOM) setPan({ x: 0, y: 0 });
        return next;
      });
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [open, mounted]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    try {
      viewport.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture opsional (mis. browser lama).
    }
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pointers = Array.from(pointersRef.current.values());
    if (pointers.length === 1) {
      gestureRef.current = {
        mode: zoom > MIN_ZOOM ? 'pan' : 'swipe',
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        startZoom: zoom,
        startDistance: 0,
        moved: false,
      };
      if (zoom > MIN_ZOOM) setDragging(true);
    } else if (pointers.length === 2) {
      const [first, second] = pointers;
      gestureRef.current = {
        mode: 'pinch',
        pointerId: event.pointerId,
        startX: (first.x + second.x) / 2,
        startY: (first.y + second.y) / 2,
        startPanX: pan.x,
        startPanY: pan.y,
        startZoom: zoom,
        startDistance: Math.max(1, distanceBetween(first, second)),
        moved: true,
      };
      setDragging(false);
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const gesture = gestureRef.current;
    if (!gesture) return;
    const pointers = Array.from(pointersRef.current.values());

    if (pointers.length >= 2 && gesture.mode !== 'pinch') {
      const [first, second] = pointers;
      gestureRef.current = {
        mode: 'pinch',
        pointerId: event.pointerId,
        startX: (first.x + second.x) / 2,
        startY: (first.y + second.y) / 2,
        startPanX: pan.x,
        startPanY: pan.y,
        startZoom: zoom,
        startDistance: Math.max(1, distanceBetween(first, second)),
        moved: true,
      };
      return;
    }

    if (gesture.mode === 'pinch' && pointers.length >= 2) {
      const nextDistance = distanceBetween(pointers[0], pointers[1]);
      const ratio = nextDistance / Math.max(1, gesture.startDistance);
      changeZoom(gesture.startZoom * ratio);
      return;
    }

    if (gesture.pointerId !== event.pointerId) return;
    if (gesture.mode === 'pan' && zoom > MIN_ZOOM) {
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (!gesture.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) gesture.moved = true;
      setPan(clampPan(gesture.startPanX + dx, gesture.startPanY + dy, zoom));
      return;
    }
    if (gesture.mode === 'swipe') {
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (!gesture.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) gesture.moved = true;
    }
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const gesture = gestureRef.current;
    const pointer = pointersRef.current.get(event.pointerId);
    pointersRef.current.delete(event.pointerId);

    if (gesture?.mode === 'pinch') {
      if (pointersRef.current.size < 2) {
        gestureRef.current = null;
        setDragging(false);
      }
      return;
    }

    if (gesture && gesture.pointerId === event.pointerId) {
      if (!cancelled && gesture.mode === 'swipe') {
        const dx = (pointer?.x ?? gesture.startX) - gesture.startX;
        const dy = (pointer?.y ?? gesture.startY) - gesture.startY;
        if (
          Math.abs(dx) > SWIPE_THRESHOLD &&
          Math.abs(dx) > Math.abs(dy) * 1.25 &&
          total > 1
        ) {
          goTo(dx < 0 ? 1 : -1);
        } else if (
          !gesture.moved &&
          event.pointerType === 'touch' &&
          Math.abs(dx) < 12 &&
          Math.abs(dy) < 12
        ) {
          const now = Date.now();
          if (now - lastTapRef.current <= DOUBLE_TAP_MS) {
            lastTapRef.current = 0;
            toggleZoom();
          } else {
            lastTapRef.current = now;
          }
        }
      }
      gestureRef.current = null;
      setDragging(false);
    }

    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
      setDragging(false);
    }
  };

  const zoomPercent = useMemo(() => `${Math.round(zoom * 100)}%`, [zoom]);
  const fallbackName = t('clinicalPhoto.fallbackName', { index: index + 1 });
  const filename = photo?.filename?.trim() || fallbackName;
  const caption = photo?.caption?.trim() || '';

  const controlButton =
    'inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-ink';

  if (!mounted || total === 0 || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('clinicalPhoto.viewer')}
      tabIndex={-1}
      className="fixed inset-0 z-[120] flex flex-col focus:outline-none"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 bg-ink/85 transition-opacity duration-200 ease-out ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        className={`relative flex min-h-0 flex-1 flex-col transition-[opacity,transform] duration-200 ease-out ${
          visible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
      >
        <header className="flex items-center justify-between gap-2 px-3 py-2 text-surface sm:px-5">
          <span
            aria-live="polite"
            className="min-w-0 truncate font-mono text-[11px] tabular-nums text-surface"
          >
            {total > 1 ? `${index + 1} / ${total}` : t('clinicalPhoto.label')}
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('clinicalPhoto.close')}
            title={t('clinicalPhoto.close')}
            className={controlButton}
          >
            <X size={17} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <div
          ref={viewportRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => finishPointer(event)}
          onPointerCancel={(event) => finishPointer(event, true)}
          onDoubleClick={toggleZoom}
          className={`relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden px-2 py-1 select-none sm:px-16 ${
            zoom > MIN_ZOOM ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
          }`}
        >
          {total > 1 && (
            <button
              type="button"
              onClick={() => goTo(-1)}
              disabled={index <= 0}
              aria-label={t('clinicalPhoto.prev')}
              title={t('clinicalPhoto.prev')}
              className={`${controlButton} absolute left-1 top-1/2 z-10 -translate-y-1/2 sm:left-4`}
            >
              <ChevronLeft size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}

          <div
            className={`flex h-full w-full items-center justify-center transition-[opacity,transform] duration-200 ease-out ${
              visible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
            }`}
          >
            {imageState === 'error' ? (
              <div className="flex flex-col items-center gap-2 text-center text-surface">
                <ImageOff size={24} strokeWidth={1.6} aria-hidden="true" />
                <p className="text-[12px]">{t('clinicalPhoto.loadError')}</p>
              </div>
            ) : (
              <img
                src={photo?.url}
                alt={caption || filename}
                draggable={false}
                onLoad={() => setImageState('ready')}
                onError={() => setImageState('error')}
                style={{
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  transition: dragging ? 'none' : 'transform 150ms ease-out',
                }}
                className={`max-h-full max-w-full origin-center object-contain select-none ${
                  imageState === 'ready' ? 'opacity-100' : 'opacity-0'
                }`}
              />
            )}
          </div>

          {total > 1 && (
            <button
              type="button"
              onClick={() => goTo(1)}
              disabled={index >= total - 1}
              aria-label={t('clinicalPhoto.next')}
              title={t('clinicalPhoto.next')}
              className={`${controlButton} absolute right-1 top-1/2 z-10 -translate-y-1/2 sm:right-4`}
            >
              <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
        </div>

        <footer className="border-t border-border/25 bg-ink/70 px-3 py-2.5 sm:px-5">
          <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 text-center sm:text-left">
              <p className="break-words font-mono text-[11px] text-surface sm:text-[12px]">
                {filename}
              </p>
              {caption && (
                <p className="mt-0.5 break-words text-[11px] leading-relaxed text-surface opacity-80">
                  {caption}
                </p>
              )}
              <p className="mt-0.5 text-[10px] leading-relaxed text-surface opacity-60">
                {t('clinicalPhoto.zoomHint')}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => changeZoom(zoom - ZOOM_STEP)}
                disabled={zoom <= MIN_ZOOM}
                aria-label={t('clinicalPhoto.zoomOut')}
                title={t('clinicalPhoto.zoomOut')}
                className={controlButton}
              >
                <ZoomOut size={15} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <span
                aria-live="polite"
                className="inline-flex h-11 min-w-[56px] items-center justify-center rounded-sm border border-border/25 bg-surface/10 px-2 font-mono text-[11px] tabular-nums text-surface"
              >
                {zoomPercent}
              </span>
              <button
                type="button"
                onClick={() => changeZoom(zoom + ZOOM_STEP)}
                disabled={zoom >= MAX_ZOOM}
                aria-label={t('clinicalPhoto.zoomIn')}
                title={t('clinicalPhoto.zoomIn')}
                className={controlButton}
              >
                <ZoomIn size={15} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={resetZoom}
                aria-label={t('clinicalPhoto.resetZoom')}
                title={t('clinicalPhoto.resetZoom')}
                aria-pressed={zoom > MIN_ZOOM}
                disabled={zoom <= MIN_ZOOM && pan.x === 0 && pan.y === 0}
                className={controlButton}
              >
                <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
                <span className="hidden sm:inline">{t('clinicalPhoto.resetZoom')}</span>
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
