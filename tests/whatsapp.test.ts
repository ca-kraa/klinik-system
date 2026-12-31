import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWhatsAppChatUrl, buildWhatsAppTemplateUrl, isE164 } from '../src/lib/whatsapp.ts';

test('buildWhatsAppTemplateUrl membuat tautan redirect dengan pesan terenkode', () => {
  const url = buildWhatsAppTemplateUrl('+6281234567890', 'Halo\nDunia & 100%');
  assert.equal(
    url,
    'https://dermave.id/go/wa?phone=%2B6281234567890&text=Halo%0ADunia+%26+100%25',
  );
});

test('buildWhatsAppTemplateUrl menolak nomor tidak valid', () => {
  assert.equal(buildWhatsAppTemplateUrl('081234567890', 'Halo'), null);
  assert.equal(buildWhatsAppTemplateUrl('', 'Halo'), null);
  assert.equal(buildWhatsAppTemplateUrl('+62', 'Halo'), null);
});

test('buildWhatsAppTemplateUrl tetap mengirim pesan kosong', () => {
  assert.equal(
    buildWhatsAppTemplateUrl('+6281234567890', ''),
    'https://dermave.id/go/wa?phone=%2B6281234567890',
  );
});

test('buildWhatsAppChatUrl tidak menyertakan parameter text', () => {
  const url = buildWhatsAppChatUrl('+6281234567890');
  assert.equal(url, 'https://dermave.id/go/wa?phone=%2B6281234567890');
  assert.equal(url?.includes('text='), false);
});

test('buildWhatsAppChatUrl menolak nomor tidak valid', () => {
  assert.equal(buildWhatsAppChatUrl('6281234567890'), null);
  assert.equal(buildWhatsAppChatUrl('+123'), null);
});

test('isE164 hanya menerima format E.164', () => {
  assert.equal(isE164('+6281234567890'), true);
  assert.equal(isE164('+1 415 555 2671'), false);
  assert.equal(isE164(null), false);
});
