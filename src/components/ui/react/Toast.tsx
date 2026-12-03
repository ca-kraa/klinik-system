import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { atom } from 'nanostores';

interface ToastMessage {
  id: number;
  message: string;
}

export const $toasts = atom<ToastMessage[]>([]);

let counter = 0;

export function pushToast(message: string): void {
  counter += 1;
  const id = counter;
  $toasts.set([...$toasts.get(), { id, message }]);
  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      $toasts.set($toasts.get().filter((toast) => toast.id !== id));
    }, 3200);
  }
}

export default function ToastHost() {
  const toasts = useStore($toasts);
  // Saat drawer/modal terbuka, footer tombol aksi ada di kanan bawah. Toast
  // dipindah ke kiri agar tidak tertimpa tombol Simpan/Lanjutkan.
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const check = () => {
      setModalOpen(Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]')));
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['role', 'aria-modal', 'class', 'style'],
    });
    return () => observer.disconnect();
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      className={`fixed z-[60] flex w-[min(92vw,340px)] flex-col gap-2 ${
        modalOpen ? 'bottom-24 left-4' : 'bottom-20 right-4 sm:bottom-6'
      }`}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="anim-fade-up flex items-start gap-2 rounded-sm border border-border bg-surface px-4 py-3 text-[13px] text-ink shadow-hairline"
        >
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ok-ink" aria-hidden="true" />
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
