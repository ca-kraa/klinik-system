import { useEffect, useRef } from 'react';
import { useStore } from '@nanostores/react';
import {
  $bookings,
  $invoices,
  $prescriptions,
  $sessionId,
} from '../../stores/clinic';
import { translateNow } from '../../lib/i18n';
import { playNotifSound, type NotifEvent } from '../../lib/notifAudio';
import { CLINIC } from '../../stores/seed';

const BASELINE_MS = 4000;

const canNotify = (): boolean =>
  typeof Notification !== 'undefined' && Notification.permission === 'granted';

const fire = (event: NotifEvent, title: string, body: string, tag: string): void => {
  playNotifSound(event);
  if (!canNotify()) return;
  try {
    const notification = new Notification(title, {
      body,
      tag,
      icon: '/favicon-32x32.png',
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Beberapa browser mobile menolak konstruktor Notification; suara tetap berbunyi.
  }
};

/**
 * Memantau perubahan store dari sinkronisasi real-time (SSE + state):
 * booking online/antrean baru (booking), siap bayar (payment), resep baru
 * (pharmacy), penugasan terapis (therapist), dan panggilan dokter (doctor).
 * Super Admin ikut mendengar suara sesuai jenis event karena watcher memilih
 * file audio dari event, bukan dari peran.
 */
export default function NotificationWatcher() {
  const sessionId = useStore($sessionId);
  const bookings = useStore($bookings);
  const invoices = useStore($invoices);
  const prescriptions = useStore($prescriptions);

  const bookingStatuses = useRef<Map<string, string> | null>(null);
  const invoiceStages = useRef<Map<string, string> | null>(null);
  const rxSeen = useRef<Set<string> | null>(null);
  const baselineUntil = useRef<number>(0);

  useEffect(() => {
    if (!sessionId) {
      bookingStatuses.current = null;
      invoiceStages.current = null;
      rxSeen.current = null;
      return;
    }
    const now = Date.now();
    if (bookingStatuses.current === null) {
      bookingStatuses.current = new Map(bookings.map((row) => [row.code, row.status]));
      invoiceStages.current = new Map(invoices.map((row) => [row.id, `${row.status}:${row.stage}`]));
      rxSeen.current = new Set(prescriptions.map((row) => row.id));
      baselineUntil.current = now + BASELINE_MS;
      return;
    }
    const baseline = now < baselineUntil.current;
    const nextBookings = new Map(bookingStatuses.current);
    for (const booking of bookings) {
      const previous = bookingStatuses.current.get(booking.code);
      nextBookings.set(booking.code, booking.status);
      if (baseline) continue;
      const isTherapist = booking.handledBy === 'therapist';
      // Notifikasi terapis hanya untuk perangkat terapis yang ditugaskan.
      const assignedTherapist = !isTherapist || !booking.therapistId || booking.therapistId === sessionId;
      if (previous === undefined) {
        if (booking.online || booking.status === 'Checked-In') {
          if (assignedTherapist)
            fire(
            isTherapist ? 'therapist' : 'booking',
            translateNow(isTherapist ? 'notif.therapistTitle' : 'notif.newPatientTitle', {
              clinic: CLINIC.name,
            }),
            translateNow(isTherapist ? 'notif.therapistBody' : 'notif.newPatientBody', {
              name: booking.name,
              code: booking.code,
            }),
            `${isTherapist ? 'therapist' : 'booking'}-new-${booking.code}`,
          );
        }
      } else if (previous === 'Booked' && booking.status === 'Checked-In') {
        if (assignedTherapist)
          fire(
          isTherapist ? 'therapist' : 'doctor',
          translateNow(isTherapist ? 'notif.therapistTitle' : 'notif.queueTitle', {
            clinic: CLINIC.name,
          }),
          translateNow(isTherapist ? 'notif.therapistBody' : 'notif.queueBody', {
            name: booking.name,
            code: booking.code,
          }),
          `booking-queue-${booking.code}`,
        );
      }
    }
    bookingStatuses.current = nextBookings;

    const nextInvoices = new Map(invoiceStages.current ?? []);
    for (const invoice of invoices) {
      const key = `${invoice.status}:${invoice.stage}`;
      const previous = invoiceStages.current?.get(invoice.id);
      nextInvoices.set(invoice.id, key);
      if (baseline) continue;
      if (invoice.status === 'Open' && invoice.stage === 'Ready' && previous !== key) {
        fire(
          'payment',
          translateNow('notif.readyPayTitle', { clinic: CLINIC.name }),
          translateNow('notif.readyPayBody', { name: invoice.patient, code: invoice.code }),
          `invoice-ready-${invoice.id}`,
        );
      }
      // Resep baru muncul di antrean apoteker setelah front desk melunasi
      // tagihan; beri notifikasi saat invoice berubah menjadi Paid.
      if (
        invoice.status === 'Paid' &&
        previous?.startsWith('Open:') &&
        prescriptions.some(
          (rx) => rx.code === invoice.code && rx.status !== 'Completed',
        )
      ) {
        const pendingRx = prescriptions.find(
          (rx) => rx.code === invoice.code && rx.status !== 'Completed',
        );
        fire(
          'pharmacy',
          translateNow('notif.newRxTitle', { clinic: CLINIC.name }),
          translateNow('notif.newRxBody', {
            name: pendingRx?.patient ?? invoice.patient,
            code: invoice.code,
          }),
          `rx-paid-${invoice.id}`,
        );
      }
    }
    invoiceStages.current = nextInvoices;

    const nextRx = new Set(rxSeen.current ?? []);
    for (const rx of prescriptions) {
      if (nextRx.has(rx.id)) continue;
      nextRx.add(rx.id);
      if (baseline) continue;
      // Resep yang masih punya invoice terbuka menunggu pembayaran front desk;
      // notifikasi dikirim saat invoice dilunasi, bukan sekarang.
      const unpaid = invoices.some(
        (invoice) => invoice.code === rx.code && invoice.status === 'Open',
      );
      if (rx.status === 'Pending' && !unpaid) {
        fire(
          'pharmacy',
          translateNow('notif.newRxTitle', { clinic: CLINIC.name }),
          translateNow('notif.newRxBody', { name: rx.patient, code: rx.code }),
          `rx-new-${rx.id}`,
        );
      }
    }
    rxSeen.current = nextRx;
  }, [sessionId, bookings, invoices, prescriptions]);

  return null;
}
