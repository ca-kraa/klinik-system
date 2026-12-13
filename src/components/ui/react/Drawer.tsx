import { useEffect, useRef, useState, type ReactNode } from 'react';
import { lockBodyScroll } from '../../../lib/scrollLock';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
  bodyClass?: string;
  closeLabel?: string;
  /** Aksi tambahan di sisi kanan header, di kiri tombol tutup. */
  headerAction?: ReactNode;
}

export default function Drawer({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  widthClass = 'sm:w-[420px]',
  bodyClass,
  closeLabel = 'Tutup',
  headerAction,
}: DrawerProps) {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // Dua frame dipakai agar panel sempat dicat dalam keadaan tersembunyi
      // (translate-x-full), sehingga transisi masuk selalu terlihat — termasuk
      // saat drawer dibuka pada render pertama atau di dalam view transition.
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    setVisible(false);
    // Samakan dengan durasi transisi panel agar slide-out selesai sebelum
    // drawer dilepas dari DOM.
    const timer = window.setTimeout(() => setMounted(false), 200);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !mounted) return;
    const panel = panelRef.current;
    const focusable = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.offsetParent !== null);
    const focusFrame = requestAnimationFrame(() => {
      const target = focusable()[0];
      // Panel masih bergeser masuk pada frame ini; jangan biarkan fokus
      // memicu gulir horizontal ke posisi di luar layar.
      target?.focus({ preventScroll: true });
    });
    // Drawer berisi formulir: jangan tutup lewat Esc/klik luar. Hanya tombol
    // tutup eksplisit yang boleh menutup, dan fokus tetap terkurung di panel.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const unlock = lockBodyScroll();
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onKey);
      unlock();
    };
  }, [open, mounted]);

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div
        className={`absolute inset-0 bg-ink/25 transition-opacity ${
          visible ? 'opacity-100 duration-200 ease-out' : 'opacity-0 duration-150 ease-in'
        }`}
        aria-hidden="true"
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`absolute right-0 top-0 flex h-full w-full flex-col border-l border-border bg-surface shadow-hairline transition-[translate] ${
          visible ? 'translate-x-0 duration-200 ease-out' : 'translate-x-full duration-150 ease-in'
        } ${widthClass}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0">
            {eyebrow && (
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{eyebrow}</p>
            )}
            <h2 className="mt-0.5 text-[17px] font-semibold text-ink">{title}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerAction}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <path d="M3 3l8 8M11 3l-8 8" stroke-linecap="round" />
            </svg>
          </button>
        </div>
        <div className={`scroll-slim flex-1 overflow-y-auto px-6 py-5 ${bodyClass ?? ''}`}>{children}</div>
        {footer && <div className="border-t border-border px-6 py-4">{footer}</div>}
      </aside>
    </div>
  );
}
