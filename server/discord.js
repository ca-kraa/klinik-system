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

export const notifyCashPayment = (invoice, actor = '') =>
  send({
    username: 'DERMA VE Payment',
    embeds: [
      {
        title: '💵 Pembayaran tunai diterima',
        color: 0x3f624d,
        timestamp: new Date().toISOString(),
        fields: [
          { name: 'Invoice', value: invoice.invoiceNo ?? '—', inline: true },
          { name: 'ID transaksi', value: invoice.transactionId ?? '—', inline: true },
          { name: 'Metode', value: invoice.method ?? 'Cash (Tunai)', inline: true },
          { name: 'Nominal', value: rupiah(invoice.total), inline: true },
          { name: 'Pasien', value: `${maskName(invoice.patient)} · ${invoice.code ?? '—'}`, inline: true },
          { name: 'Kasir', value: actor || invoice.cashier || '—', inline: true },
        ],
        footer: { text: 'Pembayaran manual front desk' },
      },
    ],
  });
