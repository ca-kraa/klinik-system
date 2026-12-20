import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, X } from 'lucide-react';
import { useI18n } from '../../lib/i18n';

const CLOSE_DELAY_MS = 800;
const CLOSE_CHECK_MS = 350;

const returnIdFromPath = (): string => {
  const segments = window.location.pathname.split('/').filter(Boolean);
  const index = segments.indexOf('bayar');
  if (index < 0) return '';
  // /bayar/<id>/selesai
  const raw = segments[index + 2] === 'selesai' ? segments[index + 1] : '';
  try {
    return decodeURIComponent(raw || '');
  } catch {
    return raw || '';
  }
};

/**
 * Halaman kembali setelah pembayaran. Memberi sinyal ke tab utama lewat
 * postMessage, lalu menutup popup. Bila popup tidak bisa ditutup (mobile/tab
 * baru), tampilkan fallback dengan tombol kembali ke tagihan.
 */
export default function PaymentReturn() {
  const { t } = useI18n();
  const [closing, setClosing] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  const [hasOpener, setHasOpener] = useState(false);
  const idRef = useRef('');

  useEffect(() => {
    const id = returnIdFromPath();
    idRef.current = id;
    let opener: Window | null = null;
    try {
      opener = window.opener && !window.opener.closed ? window.opener : null;
    } catch {
      opener = null;
    }
    setHasOpener(Boolean(opener));

    if (!opener) {
      setShowFallback(true);
      return;
    }

    try {
      opener.postMessage({ type: 'PAYMENT_CHECKOUT_RETURN', id }, window.location.origin);
    } catch {
      // Tab utama mungkin sudah ditutup; fallback tetap ditampilkan.
    }

    setClosing(true);
    let checkTimer = 0;
    const closeTimer = window.setTimeout(() => {
      try {
        window.close();
      } catch {
        // Browser bisa memblokir window.close(); fallback di bawah menanganinya.
      }
      checkTimer = window.setTimeout(() => {
        if (!window.closed) {
          setClosing(false);
          setShowFallback(true);
        }
      }, CLOSE_CHECK_MS);
    }, CLOSE_DELAY_MS);

    return () => {
      window.clearTimeout(closeTimer);
      window.clearTimeout(checkTimer);
    };
  }, []);

  const billHref = idRef.current ? `/bayar/${encodeURIComponent(idRef.current)}` : '/bayar';

  const closeWindow = () => {
    try {
      window.close();
    } catch {
      // Diabaikan; pengguna tetap bisa memakai tombol kembali ke tagihan.
    }
  };

  if (closing && hasOpener && !showFallback) {
    return (
      <section
        role="status"
        aria-live="polite"
        className="anim-fade-up mx-auto w-full max-w-[440px] rounded-md border border-border bg-surface p-6 text-center shadow-hairline"
      >
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-ok-bg text-ok-ink">
          <Check size={18} strokeWidth={2.1} aria-hidden="true" />
        </span>
        <h1 className="mt-3 text-[16px] font-semibold text-ink">
          {t('paymentReturn.title')}
        </h1>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          {t('paymentReturn.closing')}
        </p>
      </section>
    );
  }

  return (
    <section className="anim-fade-up mx-auto w-full max-w-[440px] rounded-md border border-border bg-surface p-6 text-center shadow-hairline">
      <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-ok-bg text-ok-ink">
        <Check size={18} strokeWidth={2.1} aria-hidden="true" />
      </span>
      <h1 className="mt-3 text-[16px] font-semibold text-ink">{t('paymentReturn.title')}</h1>
      <p className="mt-1.5 text-[12px] leading-relaxed text-ink">{t('paymentReturn.thanks')}</p>
      <p className="mt-1 text-[11px] leading-relaxed text-muted">{t('paymentReturn.hint')}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <button
          type="button"
          onClick={closeWindow}
          className="btn btn-secondary inline-flex h-11 items-center justify-center gap-1.5"
        >
          <X size={14} strokeWidth={1.9} aria-hidden="true" />
          {t('paymentReturn.closeWindow')}
        </button>
        <a
          href={billHref}
          className="btn btn-primary inline-flex h-11 items-center justify-center gap-1.5"
        >
          <ArrowLeft size={14} strokeWidth={1.9} aria-hidden="true" />
          {t('paymentReturn.backToBill')}
        </a>
      </div>
    </section>
  );
}
