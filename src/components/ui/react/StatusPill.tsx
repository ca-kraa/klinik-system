import type { BookingStatus, RxStatus } from '../../../stores/seed';

const bookingStyles: Record<BookingStatus, string> = {
  Booked: 'bg-surface-alt text-muted',
  'Checked-In': 'bg-ok-bg text-ok-ink',
  'In Room': 'bg-warn-bg text-warn-ink',
  Completed: 'bg-ok-bg text-ok-ink opacity-60',
};

export function BookingStatusPill({ status }: { status: BookingStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] ${bookingStyles[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {status}
    </span>
  );
}

const rxStyles: Record<RxStatus, string> = {
  Pending: 'bg-surface-alt text-muted',
  Compounding: 'bg-warn-bg text-warn-ink',
  'Ready for Pickup': 'bg-ok-bg text-ok-ink',
  Completed: 'bg-ok-bg text-ok-ink opacity-60',
};

export function RxStatusPill({ status }: { status: RxStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] ${rxStyles[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {status}
    </span>
  );
}

export default function StatusPill({ status }: { status: BookingStatus }) {
  return <BookingStatusPill status={status} />;
}
