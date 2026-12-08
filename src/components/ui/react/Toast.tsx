import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { atom } from 'nanostores';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  tone?: ToastTone;
  /** Lama tampil dalam milidetik. Default 6 detik (5–10 detik). */
  duration?: number;
  /** Bila true, toast bertahan sampai ditutup manual (mis. error yang harus diakui). */
  persistent?: boolean;
}

interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

export const $toasts = atom<ToastMessage[]>([]);

let counter = 0;

const DEFAULT_DURATION: Record<ToastTone, number> = {
  success: 6000,
  info: 6000,
  warning: 7000,
  error: 9000,
};

const dismissToast = (id: number): void => {
  $toasts.set($toasts.get().filter((toast) => toast.id !== id));
};

export function pushToast(
  message: string,
  toneOrOptions: ToastTone | ToastOptions = 'success',
): void {
  const options: ToastOptions =
    typeof toneOrOptions === 'string' ? { tone: toneOrOptions } : toneOrOptions;
  counter += 1;
  const id = counter;
  const tone = options.tone ?? 'success';
  $toasts.set([...$toasts.get(), { id, message, tone }]);
  if (typeof window !== 'undefined' && !options.persistent) {
    const duration = options.duration ?? DEFAULT_DURATION[tone];
    window.setTimeout(() => dismissToast(id), duration);
  }
}

const TONE_STYLE: Record<
  ToastTone,
  { icon: typeof Info; chip: string; text: string; accent: string; label: TranslationKey }
> = {
  success: {
    icon: CheckCircle2,
    chip: 'bg-ok-bg text-ok-ink',
    text: 'text-ok-ink',
    accent: 'bg-ok-ink',
    label: 'toast.success',
  },
  error: {
    icon: AlertCircle,
    chip: 'bg-danger-bg text-danger-ink',
    text: 'text-danger-ink',
    accent: 'bg-danger-ink',
    label: 'toast.error',
  },
  warning: {
    icon: TriangleAlert,
    chip: 'bg-warn-bg text-warn-ink',
    text: 'text-warn-ink',
    accent: 'bg-warn-ink',
    label: 'toast.warning',
  },
  info: {
    icon: Info,
    chip: 'bg-sand text-sand-ink',
    text: 'text-sand-ink',
    accent: 'bg-brand',
    label: 'toast.info',
  },
};

export default function ToastHost() {
  const toasts = useStore($toasts);
  const { t } = useI18n();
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
      aria-live="polite"
      className={`pointer-events-none fixed z-[80] flex w-[min(92vw,360px)] flex-col gap-2 ${
        modalOpen ? 'left-4 top-20 sm:left-6' : 'right-4 top-4 sm:right-6 sm:top-6'
      }`}
    >
      {toasts.map((toast) => {
        const tone = TONE_STYLE[toast.tone];
        const Icon = tone.icon;
        return (
          <div
            key={toast.id}
            role="status"
            aria-live="polite"
            className="anim-fade-up pointer-events-auto relative flex items-start gap-2.5 overflow-hidden rounded-md border border-border bg-surface py-2.5 pl-4 pr-2.5 text-ink shadow-hairline"
          >
            <span
              className={`absolute inset-y-0 left-0 w-[3px] ${tone.accent}`}
              aria-hidden="true"
            />
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm ${tone.chip}`}
              aria-hidden="true"
            >
              <Icon size={15} strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <p
                className={`text-[9px] font-semibold uppercase tracking-[0.12em] ${tone.text}`}
              >
                {t(tone.label)}
              </p>
              <p className="mt-0.5 break-words text-[12px] leading-relaxed text-ink">
                {toast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label={t('toast.close')}
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
            >
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
