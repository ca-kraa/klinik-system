import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { lockBodyScroll } from '../../../lib/scrollLock';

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

const EXIT_MS = 200;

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
      // Render dulu keadaan awal (opacity-0 scale-95), lalu aktifkan keadaan
      // akhir setelah dua frame agar browser sempat melukis awal dan transisi
      // buka tidak tampil sebagai snap instan.
      setMounted(true);
      setVisible(false);
      let second = 0;
      const first = window.requestAnimationFrame(() => {
        second = window.requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        window.cancelAnimationFrame(first);
        window.cancelAnimationFrame(second);
      };
    }
    setVisible(false);
    // Panel baru dilepas setelah transisi keluar selesai.
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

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
        className={`absolute inset-0 bg-ink/30 transition-opacity duration-200 ease-out ${
          visible ? 'opacity-100' : 'opacity-0'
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
        className={`relative transition-[opacity,scale,translate] duration-200 ease-out focus:outline-none ${
          visible ? 'translate-y-0 scale-100 opacity-100' : 'scale-95 opacity-0'
        } ${panelClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
