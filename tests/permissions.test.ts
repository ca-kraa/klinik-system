import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { canCompleteVisit } from '../src/lib/permissions.ts';

const source = (file: string) => readFile(path.join(process.cwd(), file), 'utf8');

test('hanya apoteker dan Super Admin yang boleh menyelesaikan kunjungan', () => {
  assert.equal(canCompleteVisit('apoteker'), true);
  assert.equal(canCompleteVisit('superadmin'), true);
  assert.equal(canCompleteVisit('dokter'), false);
  assert.equal(canCompleteVisit('register'), false);
  assert.equal(canCompleteVisit(undefined), false);
});

test('halaman tiket publik tidak lagi memuat aksi selesaikan kunjungan', async () => {
  const ticket = await source('src/components/booking/react/TicketCard.tsx');
  assert.equal(ticket.includes('finishVisit'), false);
  assert.equal(ticket.includes('finishOpen'), false);
  assert.equal(ticket.includes('Selesaikan Kunjungan'), false);

  const id = JSON.parse(await source('src/lib/locales/id.json'));
  assert.equal('booking.finishVisit' in id, false);
  assert.equal('booking.finishTitle' in id, false);
});

test('dokter tidak dapat menandai kunjungan selesai dari UI', async () => {
  const doctor = await source('src/components/workspace/dokter/DokterView.tsx');
  assert.equal(doctor.includes('finishPatient'), false);
  assert.equal(doctor.includes("updateBookingStatus(active.code, 'Completed')"), false);
  assert.equal(doctor.includes('Selesaikan Pasien'), false);
});

test('aksi selesai di apoteker dibatasi oleh peran', async () => {
  const apoteker = await source('src/components/workspace/apoteker/ApotekerView.tsx');
  assert.ok(apoteker.includes('canComplete={canCompleteVisit(me.role)}'));

  const payment = await source('src/components/workspace/apoteker/PharmacyPayment.tsx');
  assert.ok(payment.includes('canComplete && ('));
  assert.ok(payment.includes('if (!canComplete)'));
});
