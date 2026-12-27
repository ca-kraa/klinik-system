import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Banknote, ReceiptText } from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import PharmacyPayment from '../apoteker/PharmacyPayment';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { $bookings, $invoices, invoiceSubtotal, requestCall } from '../../../stores/clinic';
import { formatIDR } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import { DEEP_LINK_EVENT, type DeepLinkIntent } from '../../../lib/deepLink';

export default function SiapBayarView() {
  const { t } = useI18n();
  const bookings = useStore($bookings);
  const invoices = useStore($invoices);
  const [payCode, setPayCode] = useState<string | null>(null);
  const [deepInvoice, setDeepInvoice] = useState<string | null>(null);
  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'dokter', 'superadmin']);

  // Deep link `open-payment`: buka drawer pembayaran untuk invoice tersebut.
  useEffect(() => {
    const handler = (event: Event) => {
      const intent = (event as CustomEvent<DeepLinkIntent>).detail;
      if (intent?.action === 'open-payment' && intent.params.invoice) {
        setDeepInvoice(intent.params.invoice);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, handler);
    return () => window.removeEventListener(DEEP_LINK_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!deepInvoice) return;
    const match = invoices.find(
      (invoice) => invoice.invoiceNo === deepInvoice || invoice.code === deepInvoice,
    );
    if (!match) {
      if (invoices.length > 0) {
        pushToast(t('deepLink.notFound'), 'error');
        setDeepInvoice(null);
      }
      return;
    }
    setDeepInvoice(null);
    setPayCode(match.code);
  }, [deepInvoice, invoices, t]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const paymentQueue = invoices
    .filter(
      (invoice) =>
        invoice.status === 'Open' &&
        invoice.stage === 'Ready' &&
        !bookings.some((booking) => booking.code === invoice.code && booking.status === 'Completed'),
    )
    .slice()
    .sort((a, b) => String(b.code).localeCompare(String(a.code), undefined, { numeric: true }));

  return (
    <div className="space-y-4">
      <div className="anim-fade-up flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <Banknote size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              {t('nav.siapBayar')}
              <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                {paymentQueue.length}
              </span>
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">{t('payment.queueHint')}</p>
          </div>
        </div>
      </div>

      <section className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <ReceiptText size={15} strokeWidth={1.8} aria-hidden="true" />
          <p className="text-[13px] font-semibold text-ink">{t('payment.readyTitle')}</p>
        </div>
        {paymentQueue.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12px] text-muted">{t('payment.allPaid')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {paymentQueue.map((invoice) => {
              const booking = bookings.find((row) => row.code === invoice.code);
              return (
                <li
                  key={invoice.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
                      <span className="font-mono tabular-nums">{invoice.code}</span>
                      <span className="truncate">{invoice.patient}</span>
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                      {invoice.invoiceNo} · {formatIDR(invoiceSubtotal(invoice))}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void requestCall({
                          code: invoice.code,
                          name: booking?.name ?? invoice.patient,
                          point: 'apoteker',
                        }).then((ok) =>
                          pushToast(
                            ok ? t('payment.called', { code: invoice.code }) : t('payment.callFailed'),
                            ok ? 'success' : 'error',
                          ),
                        );
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      {t('payment.call')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayCode(invoice.code)}
                      className="inline-flex h-8 items-center gap-1 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover"
                    >
                      {t('payment.pay')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Drawer
        open={payCode !== null}
        onClose={() => setPayCode(null)}
        eyebrow={payCode ? `${payCode} · ${t('payment.title')}` : undefined}
        title={t('payment.title')}
        widthClass="sm:w-[560px]"
      >
        {payCode && <PharmacyPayment focusCode={payCode} embedded canComplete />}
      </Drawer>

      <ToastHost />
    </div>
  );
}
