import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  History,
  QrCode,
  RefreshCw,
  Timer,
  X,
} from 'lucide-react';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import ConfirmDialog from '../../ui/react/ConfirmDialog';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import RefreshButton from '../../ui/react/RefreshButton';
import { formatIDR } from '../../../lib/format';
import {
  cancelDokuPayment,
  getDokuPayment,
  simulateDokuPayment,
  syncDokuPayment,
  type DokuPayment,
} from '../../../lib/doku';

const copyText = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
};

const remainingOf = (expiresAt?: string): number => {
  const time = Date.parse(expiresAt ?? '');
  if (!Number.isFinite(time)) return 0;
  return Math.max(0, time - Date.now());
};

const clockOf = (ms: number): string => {
  const total = Math.floor(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

export default function PaymentView() {
  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);
  const [id, setId] = useState('');
  const [payment, setPayment] = useState<DokuPayment | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [qrImage, setQrImage] = useState('');
  const [remaining, setRemaining] = useState(0);
  const [confirmAction, setConfirmAction] = useState<'simulate' | 'cancel' | null>(null);
  const pollBusy = useRef(false);

  const load = async () => {
    if (!id) return;
    const result = await getDokuPayment(id);
    if (result?.ok) {
      setPayment(result.payment);
      setRemaining(remainingOf(result.payment.expiresAt));
      setError('');
    } else {
      setError(result && !result.ok ? result.message : 'Pembayaran tidak ditemukan.');
    }
    setLoading(false);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setId(params.get('id') ?? '');
    setLoading(Boolean(params.get('id')));
  }, []);

  useEffect(() => {
    if (!id) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!payment) return;
    setRemaining(remainingOf(payment.expiresAt));
    const timer = window.setInterval(() => {
      const next = remainingOf(payment.expiresAt);
      setRemaining(next);
      if (next === 0 && payment.status === 'pending') void load();
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.expiresAt, payment?.status]);

  useEffect(() => {
    if (!payment || payment.status !== 'pending') return;
    // Tanya status ke DOKU tiap 10 detik; kasir tetap bisa cek manual.
    const poll = async () => {
      if (pollBusy.current) return;
      pollBusy.current = true;
      try {
        const result = await syncDokuPayment(payment.id);
        if (result?.ok) setPayment(result.payment);
      } finally {
        pollBusy.current = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 10_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.id, payment?.status]);

  useEffect(() => {
    if (!payment?.qrContent) {
      setQrImage('');
      return;
    }
    void QRCode.toDataURL(payment.qrContent, {
      margin: 1,
      width: 420,
      errorCorrectionLevel: 'M',
      color: { dark: '#1F1D1A', light: '#FFFFFF' },
    })
      .then(setQrImage)
      .catch(() => setQrImage(''));
  }, [payment?.qrContent]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const paymentWindow = payment
    ? Math.max(1, Date.parse(payment.expiresAt) - Date.parse(payment.createdAt))
    : 1;
  const paymentPercent = payment ? (remaining / paymentWindow) * 100 : 0;

  const statusTone =
    payment?.status === 'paid'
      ? 'bg-ok-bg text-ok-ink'
      : payment?.status === 'pending'
        ? 'bg-warn-bg text-warn-ink'
        : 'bg-danger-bg text-danger-ink';

  return (
    <div className="mx-auto w-full max-w-[880px] space-y-4">
      <a
        href="/workspace/apoteker"
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
        Kembali ke apoteker
      </a>

      {loading ? (
        <section className="rounded-md border border-border bg-surface p-6 text-[12px] text-muted shadow-hairline">
          Memuat pembayaran…
        </section>
      ) : !payment ? (
        <section className="rounded-md border border-border bg-surface p-6 shadow-hairline">
          <p className="text-[14px] font-semibold text-ink">Pembayaran tidak ditemukan</p>
          <p className="mt-1 text-[12px] text-muted">{error || 'ID transaksi tidak valid.'}</p>
        </section>
      ) : (
        <>
          <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  {payment.method === 'qris' ? (
                    <QrCode size={12} strokeWidth={1.9} aria-hidden="true" />
                  ) : (
                    <CreditCard size={12} strokeWidth={1.9} aria-hidden="true" />
                  )}
                  Pembayaran {payment.method === 'qris' ? 'QRIS' : 'Kartu'}
                </p>
                <p className="mt-1 font-mono text-[19px] font-semibold tabular-nums text-ink">
                  {formatIDR(payment.amount)}
                </p>
                <p className="mt-0.5 text-[12px] text-ink">{payment.patient}</p>
                <p className="font-mono text-[11px] tabular-nums text-muted">
                  {payment.invoiceNo} · {payment.code}
                </p>
              </div>
              <span
                className={`rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ${statusTone}`}
              >
                {payment.status === 'paid'
                  ? 'Lunas'
                  : payment.status === 'pending'
                    ? 'Menunggu'
                    : payment.status === 'expired'
                      ? 'Kedaluwarsa'
                      : payment.status === 'cancelled'
                        ? 'Dibatalkan'
                        : 'Gagal'}
              </span>
            </div>

            <dl className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2">
              <div>
                <dt className="text-muted">ID transaksi</dt>
                <dd className="flex items-center gap-1.5 font-mono tabular-nums text-ink">
                  {payment.id}
                  <button
                    type="button"
                    onClick={() => {
                      void copyText(payment.id);
                      pushToast('ID transaksi disalin.');
                    }}
                    aria-label="Salin ID transaksi"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border text-ink hover:bg-sand"
                  >
                    <Copy size={10} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </dd>
              </div>
              <div>
                <dt className="text-muted">Batas bayar</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {new Date(payment.expiresAt).toLocaleString('id-ID', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Nama customer</dt>
                <dd className="text-ink">{payment.customer.name}</dd>
              </div>
              <div>
                <dt className="text-muted">No. HP / email</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {payment.customer.phone || '—'} · {payment.customer.email}
                </dd>
              </div>
            </dl>

            {payment.status === 'pending' && (
              <div className="mt-4 rounded-sm border border-border bg-surface-alt px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                    <Timer size={13} strokeWidth={1.8} aria-hidden="true" />
                    Sisa waktu pembayaran
                  </span>
                  <span
                    className={`font-mono text-[17px] font-semibold tabular-nums ${
                      remaining <= 120_000 ? 'text-danger-ink' : 'text-ink'
                    }`}
                  >
                    {clockOf(remaining)}
                  </span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-border">
                  <div
                    className={`h-full transition-[width] duration-1000 ${
                      remaining <= 120_000 ? 'bg-danger-ink' : 'bg-brand'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, paymentPercent))}%` }}
                  />
                </div>
              </div>
            )}
          </section>

          {payment.status === 'pending' && payment.method === 'qris' && (
            <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-5 text-center shadow-hairline">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Pindai QRIS
              </p>
              <p className="mt-1 text-[12px] text-muted">
                QR dinamis berlaku 15 menit. Halaman ini bisa dimuat ulang tanpa membuat QR baru.
              </p>
              {qrImage ? (
                <img
                  src={qrImage}
                  alt="QRIS pembayaran"
                  className="mx-auto mt-4 h-[260px] w-[260px] rounded-sm border border-border bg-white p-2"
                />
              ) : (
                <p className="mt-6 text-[12px] text-danger-ink">QR gagal dirender.</p>
              )}
              {payment.qrContent && (
                <div className="mx-auto mt-3 max-w-[420px]">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">
                    QR content
                  </p>
                  <code className="mt-1 block max-h-[72px] overflow-y-auto break-all rounded-sm border border-border bg-bg px-2 py-1.5 text-left font-mono text-[9.5px] text-muted scroll-slim">
                    {payment.qrContent}
                  </code>
                </div>
              )}
            </section>
          )}

          {payment.status === 'pending' && payment.method === 'card' && (
            <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-5 shadow-hairline">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Halaman checkout kartu
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Lanjutkan di halaman checkout. Status diperbarui otomatis.
              </p>
              {payment.paymentUrl ? (
                <a
                  href={payment.paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary mt-3 inline-flex"
                >
                  <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
                  Buka checkout DOKU
                </a>
              ) : (
                <p className="mt-2 text-[12px] text-danger-ink">
                  URL checkout tidak tersedia. Periksa konfigurasi DOKU.
                </p>
              )}
            </section>
          )}

          {payment.status === 'paid' && (
            <section className="anim-fade-up rounded-md border border-ok-ink/30 bg-ok-bg p-5 text-[13px] text-ok-ink shadow-hairline">
              <p className="flex items-center gap-2 font-semibold">
                <Check size={16} strokeWidth={2.2} aria-hidden="true" />
                Pembayaran lunas
              </p>
              <p className="mt-1 text-[12px]">
                Dibayar {payment.paidAt ? new Date(payment.paidAt).toLocaleString('id-ID') : '—'} ·
                invoice ditandai lunas dan kunjungan diselesaikan.
              </p>
            </section>
          )}

          {payment.events && payment.events.length > 0 && (
            <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <History size={11} strokeWidth={1.9} aria-hidden="true" /> Riwayat transaksi
              </p>
              <ol className="mt-2 space-y-1.5">
                {payment.events.map((event, index) => (
                  <li
                    key={`${event.at}-${index}`}
                    className="flex items-center justify-between gap-3 border-b border-border pb-1.5 text-[11px] last:border-b-0 last:pb-0"
                  >
                    <span className="text-ink">
                      {event.status === 'paid'
                        ? 'Lunas'
                        : event.status === 'pending'
                          ? 'Menunggu pembayaran'
                          : event.status === 'expired'
                            ? 'Kedaluwarsa'
                            : event.status === 'cancelled'
                              ? 'Dibatalkan'
                              : 'Gagal'}
                      <span className="ml-1.5 text-muted">· {event.source ?? 'sistem'}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                      {new Date(event.at).toLocaleString('id-ID', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="flex flex-wrap items-center gap-2">
            {payment.status === 'pending' && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const result = await syncDokuPayment(payment.id);
                    if (result?.ok) {
                      setPayment(result.payment);
                      pushToast('Status pembayaran diperbarui.');
                    } else {
                      pushToast(result && !result.ok ? result.message : 'Gagal cek status.', 'warning');
                    }
                  }}
                  className="btn btn-secondary btn-sm"
                >
                  <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
                  Cek status
                </button>
                <RefreshButton />
                {payment.mode === 'sandbox' && (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('simulate')}
                    className="btn btn-secondary btn-sm"
                  >
                    Simulasikan lunas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmAction('cancel')}
                  className="btn btn-ghost btn-sm"
                >
                  <X size={13} strokeWidth={1.9} aria-hidden="true" />
                  Batalkan
                </button>
              </>
            )}

          </section>
        </>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction === 'simulate' ? 'Simulasikan pembayaran lunas?' : 'Batalkan pembayaran?'}
        body={
          confirmAction === 'simulate'
            ? 'Hanya untuk sandbox. Invoice akan ditandai lunas dan kunjungan diselesaikan.'
            : 'QR/checkout tidak bisa dipakai lagi. Invoice tetap terbuka dan bisa dibuat pembayaran baru.'
        }
        confirmLabel={confirmAction === 'simulate' ? 'Ya, Lunasi' : 'Ya, Batalkan'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const action = confirmAction;
          setConfirmAction(null);
          if (!payment) return;
          const result =
            action === 'simulate'
              ? await simulateDokuPayment(payment.id)
              : await cancelDokuPayment(payment.id);
          if (result?.ok) {
            setPayment(result.payment);
            pushToast(action === 'simulate' ? 'Pembayaran ditandai lunas.' : 'Pembayaran dibatalkan.');
          } else {
            pushToast(result && !result.ok ? result.message : 'Aksi gagal.', 'warning');
          }
        }}
      />
      <ToastHost />
    </div>
  );
}
