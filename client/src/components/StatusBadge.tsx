import { BookingStatus } from '../services/api';

const STYLES: Record<BookingStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  CONFIRMED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  CANCELLED: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  COMPLETED: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  NO_SHOW: 'bg-slate-100 text-slate-700 ring-slate-600/20',
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STYLES[status]}`}
    >
      {status.replace('_', ' ')}
    </span>
  );
}
