import type { BookingStatus, RxStatus } from '../../../stores/seed';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

const BOOKING_LABEL: Record<BookingStatus, TranslationKey> = {
  Booked: 'status.booked',
  pending_schedule: 'status.pendingSchedule',
  pending_wa: 'status.pendingWa',
  'Checked-In': 'status.checkedIn',
  'In Room': 'status.inRoom',
  'Waiting Medicine': 'status.waitingMedicine',
  Completed: 'status.completed',
};

const bookingStyles: Record<BookingStatus, string> = {
  Booked: 'bg-surface-alt text-muted',
  pending_schedule: 'bg-warn-bg text-warn-ink',
  pending_wa: 'bg-warn-bg text-warn-ink',
  'Checked-In': 'bg-ok-bg text-ok-ink',
  'In Room': 'bg-warn-bg text-warn-ink',
  'Waiting Medicine': 'bg-violet-bg text-violet-ink',
  Completed: 'bg-ok-bg text-ok-ink opacity-60',
};

export function BookingStatusPill({ status }: { status: BookingStatus }) {
  const { t } = useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] ${bookingStyles[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {t(BOOKING_LABEL[status])}
    </span>
  );
}

const RX_LABEL: Record<RxStatus, TranslationKey> = {
  Pending: 'rx.statusPending',
  Compounding: 'rx.statusCompounding',
  'Ready for Pickup': 'rx.statusReady',
  Completed: 'status.completed',
};

const rxStyles: Record<RxStatus, string> = {
  Pending: 'bg-surface-alt text-muted',
  Compounding: 'bg-warn-bg text-warn-ink',
  'Ready for Pickup': 'bg-ok-bg text-ok-ink',
  Completed: 'bg-ok-bg text-ok-ink opacity-60',
};

export function RxStatusPill({ status }: { status: RxStatus }) {
  const { t } = useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] ${rxStyles[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {t(RX_LABEL[status])}
    </span>
  );
}

export default function StatusPill({ status }: { status: BookingStatus }) {
  return <BookingStatusPill status={status} />;
}
