import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WHATSAPP_TEMPLATES,
  renderTemplate,
  templateVars,
} from '../src/lib/whatsappTemplates.ts';

test('renderTemplate mengganti placeholder dan membiarkan yang kosong', () => {
  const result = renderTemplate('Halo {{patientName}}, tiket {{ticketId}}.', {
    patientName: 'Sari',
  });
  assert.equal(result, 'Halo Sari, tiket .');
});

test('renderTemplate aman terhadap karakter khusus dan tidak mengeksekusi kode', () => {
  const result = renderTemplate('Nama: {{patientName}}', {
    patientName: '$& $(rm -rf) {{ticketId}}',
  });
  assert.equal(result, 'Nama: $& $(rm -rf) {{ticketId}}');
});

test('registry berisi lima template wajib', () => {
  const ids = WHATSAPP_TEMPLATES.map((template) => template.id);
  for (const id of ['ticket', 'call', 'reschedule', 'prescription', 'reminder']) {
    assert.ok(ids.includes(id), `template ${id} hilang`);
  }
});

test('semua template dapat dirender dengan data klinik', () => {
  const vars = templateVars({
    patientName: 'Sari',
    ticketId: 'A7K2Q',
    queueNumber: 'DV-001',
    date: '9 Desember 2026',
    time: '10.00',
    doctor: 'dr. Nadine',
    clinicName: 'Klinik Badag',
    clinicAddress: 'Jakarta',
    pickupTime: '11.00',
  });
  for (const template of WHATSAPP_TEMPLATES) {
    const body = renderTemplate(template.body, vars);
    assert.ok(body.length > 20);
    assert.equal(body.includes('{{'), false);
  }
});
