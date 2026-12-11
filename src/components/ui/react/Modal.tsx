import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  onClose?: () => void;
  children: ReactNode;
  /** Label aksesibel bila tidak memakai `labelledBy`. */
  label?: string;
  /** id elemen judul di dalam modal. */
  labelledBy?: string;
  /** Kelas z-index pembungkus, mis. `z-[70]`. */
  zClass?: string;
  /** Kelas panel; tentukan lebar, padding, dan tinggi maksimum di sini. */
  panelClassName?: string;
  closeOnEscape?: boolean;
  closeOnBackdrop?: boolean;
}

const EXIT_MS = 180;

/**
 * Modal dengan animasi buka dan tutup: backdrop memudar sementara panel
 * melakukan fade + scale. Elemen tetap ter-mount selama animasi keluar supaya
 * transisinya tidak terpotong. `prefers-reduced-motion` dimatikan lewat aturan
 * global di `styles/global.css`.
 */
export default function Modal({
  open,
  onClose,
  children,
  label,
  labelledBy,
  zClass = 'z-[70]',
  panelClassName = '',
  closeOnEscape = true,
  closeOnBackdrop = false,
}: ModalProps) {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setVisible(false);
    // Panel baru dilepas setelah transisi keluar selesai.
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!mounted) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mounted]);

  useEffect(() => {
    if (!open || !closeOnEscape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeOnEscape, onClose]);

  useEffect(() => {
    if (!visible) return;
    const panel = panelRef.current;
    if (!panel) return;
    const target =
      panel.querySelector<HTMLElement>('[autofocus]') ??
      panel.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
      ) ??
      panel;
    target.focus({ preventScroll: true });
  }, [visible]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div className={`fixed inset-0 flex items-center justify-center p-4 ${zClass}`}>
      <div
        className={`absolute inset-0 bg-ink/30 transition-opacity ${
          visible ? 'opacity-100 duration-200 ease-out' : 'opacity-0 duration-150 ease-in'
        }`}
        onClick={closeOnBackdrop ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`relative transition-[opacity,scale,translate] focus:outline-none ${
          visible
            ? 'translate-y-0 scale-100 opacity-100 duration-200 ease-out'
            : 'translate-y-1 scale-95 opacity-0 duration-150 ease-in'
        } ${panelClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
