import { envValue } from './env.js';

const WEBHOOK_PATTERN = /^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\//i;

const configured = () => {
  const url = envValue('DISCORD_WEBHOOK_URL');
  return WEBHOOK_PATTERN.test(url) ? url : '';
};

export const discordConfigured = () => Boolean(configured());

const maskName = (value) =>
  String(value ?? '—')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0)}${'*'.repeat(Math.max(1, word.length - 1))}`)
    .join(' ') || '—';

const rupiah = (value) => `Rp${Number(value ?? 0).toLocaleString('id-ID')}`;

const EVENT = {
  created: { title: 'Pembayaran baru dibuat', color: 0xd9a441, icon: '🕒' },
  paid: { title: 'Pembayaran lunas', color: 0x3f624d, icon: '✅' },
  cancelled: { title: 'Pembayaran dibatalkan', color: 0xb4483a, icon: '⛔' },
  expired: { title: 'Pembayaran kedaluwarsa', color: 0x6e6a63, icon: '⌛' },
  cash: { title: 'Pembayaran tunai diterima', color: 0x3f624d, icon: '💵' },
};

const send = async (payload) => {
  const url = configured();
  if (!url) return false;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      console.warn(`[discord] webhook menolak notifikasi (${response.status}).`);
      return false;
    }
    return true;
  } catch (error) {
    // Notifikasi tidak boleh menggagalkan pembayaran.
    console.warn(`[discord] gagal mengirim notifikasi: ${error?.message ?? error}`);
    return false;
  }
};

const paymentPayload = (payment, event) => {
  const meta = EVENT[event];
  return {
    username: 'DERMA VE Payment',
    embeds: [
      {
        title: `${meta.icon} ${meta.title}`,
        color: meta.color,
        timestamp: new Date().toISOString(),
        fields: [
          { name: 'Invoice', value: payment.invoiceNo ?? '—', inline: true },
          { name: 'ID transaksi', value: payment.id ?? '—', inline: true },
          { name: 'Metode', value: payment.method === 'qris' ? 'QRIS' : payment.method === 'card' ? 'Kartu' : (payment.method ?? '—'), inline: true },
          { name: 'Nominal', value: rupiah(payment.amount), inline: true },
          { name: 'Pasien', value: `${maskName(payment.patient)} · ${payment.code ?? '—'}`, inline: true },
          { name: 'Kasir', value: payment.cashier || '—', inline: true },
          { name: 'Mode', value: payment.mode === 'production' ? 'Production' : 'Sandbox', inline: true },
          ...(payment.referenceNo
            ? [{ name: 'Reference DOKU', value: String(payment.referenceNo), inline: true }]
            : []),
          ...(payment.paidAt
            ? [{ name: 'Waktu bayar', value: new Date(payment.paidAt).toLocaleString('id-ID'), inline: true }]
            : []),
        ],
        footer: { text: 'DOKU · notifikasi pembayaran praktik' },
      },
    ],
  };
};

export const notifyPayment = (payment, event) => {
  if (!payment || !EVENT[event]) return Promise.resolve(false);
  return send(paymentPayload(payment, event));
};

export const notifyCashPayment = (invoice, actor = '') =>
  send({
    username: 'DERMA VE Payment',
    embeds: [
      {
        title: `${EVENT.cash.icon} ${EVENT.cash.title}`,
        color: EVENT.cash.color,
        timestamp: new Date().toISOString(),
        fields: [
          { name: 'Invoice', value: invoice.invoiceNo ?? '—', inline: true },
          { name: 'ID transaksi', value: invoice.transactionId ?? '—', inline: true },
          { name: 'Metode', value: invoice.method ?? 'Cash (Tunai)', inline: true },
          { name: 'Nominal', value: rupiah(invoice.total), inline: true },
          { name: 'Pasien', value: `${maskName(invoice.patient)} · ${invoice.code ?? '—'}`, inline: true },
          { name: 'Kasir', value: actor || invoice.cashier || '—', inline: true },
        ],
        footer: { text: 'Pembayaran manual meja apotek' },
      },
    ],
  });
