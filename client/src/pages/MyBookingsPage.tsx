import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { CalendarClock, Download, ExternalLink, RefreshCw, XCircle } from 'lucide-react';
import { api, Booking, extractErrorMessage, GeneratedSlot } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';

export function MyBookingsPage() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [rescheduleSlots, setRescheduleSlots] = useState<GeneratedSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const tz = user?.timezone || 'UTC';

  const loadBookings = () => {
    setLoading(true);
    api
      .get<{ bookings: Booking[] }>('/bookings/my')
      .then((res) => setBookings(res.data.bookings))
      .catch((err) => setError(extractErrorMessage(err)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadBookings();
  }, []);

  const handleCancel = async (bookingId: string) => {
    setError('');
    try {
      await api.patch(`/bookings/${bookingId}/status`, {
        status: 'CANCELLED',
        reason: 'Cancelled by customer',
      });
      loadBookings();
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not cancel booking'));
    }
  };

  const openReschedule = async (booking: Booking) => {
    setRescheduleTarget(booking);
    setLoadingSlots(true);
    setError('');
    const startDate = DateTime.now().setZone(tz).toISODate()!;
    const endDate = DateTime.now().setZone(tz).plus({ days: 7 }).toISODate()!;
    try {
      const res = await api.get<{ slots: GeneratedSlot[] }>(
        `/providers/${booking.providerId}/slots`,
        {
          params: {
            serviceId: booking.serviceId,
            startDate,
            endDate,
            timezone: tz,
          },
        },
      );
      setRescheduleSlots(res.data.slots.filter((s) => s.available));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoadingSlots(false);
    }
  };

  const confirmReschedule = async (newStartTimeUtc: string) => {
    if (!rescheduleTarget) return;
    setError('');
    try {
      await api.post(`/bookings/${rescheduleTarget.id}/reschedule`, { newStartTimeUtc });
      setRescheduleTarget(null);
      loadBookings();
    } catch (err) {
      setError(extractErrorMessage(err, 'Reschedule failed'));
    }
  };

  const handleDownloadIcs = async (bookingId: string) => {
    const res = await api.get(`/bookings/${bookingId}/ics`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = `appointment-${bookingId}.ics`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const handleGoogleCal = async (bookingId: string) => {
    const res = await api.get<{ url: string }>(`/bookings/${bookingId}/google-calendar`);
    window.open(res.data.url, '_blank', 'noopener,noreferrer');
  };

  const now = Date.now();
  const filtered = bookings.filter((b) => {
    const isPast =
      new Date(b.startTime).getTime() < now ||
      ['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(b.status);
    return tab === 'past' ? isPast : !isPast;
  });

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
            Schedule
          </p>
          <h1 className="mt-1 font-serif text-3xl text-stone-950">My Bookings</h1>
          <p className="mt-1 text-xs text-stone-500">Displayed in {tz}</p>
        </div>

        <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1 text-xs font-semibold">
          <button
            onClick={() => setTab('upcoming')}
            className={`rounded-md px-4 py-1.5 ${
              tab === 'upcoming' ? 'bg-stone-900 text-white' : 'text-stone-600'
            }`}
          >
            Upcoming
          </button>
          <button
            onClick={() => setTab('past')}
            className={`rounded-md px-4 py-1.5 ${
              tab === 'past' ? 'bg-stone-900 text-white' : 'text-stone-600'
            }`}
          >
            Past & Cancelled
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-6 space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-32 animate-pulse rounded-xl bg-stone-200" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-stone-300 bg-white p-12 text-center">
          <CalendarClock className="mx-auto h-9 w-9 text-stone-400" />
          <p className="mt-2 font-medium text-stone-700">No {tab} appointments found.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {filtered.map((b) => {
            const start = DateTime.fromISO(b.startTime).setZone(tz);
            const end = DateTime.fromISO(b.endTime).setZone(tz);
            const canModify = b.status === 'PENDING' || b.status === 'CONFIRMED';

            return (
              <div
                key={b.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <StatusBadge status={b.status} />
                    <span className="text-xs font-medium text-stone-500">
                      {b.provider.category}
                    </span>
                  </div>
                  <h2 className="mt-2 text-base font-bold text-stone-950">
                    {b.service.name} · {b.provider.businessName}
                  </h2>
                  <p className="mt-1 text-sm font-medium text-stone-700">
                    {start.toFormat('EEE, MMM d, yyyy')} · {start.toFormat('HH:mm')} –{' '}
                    {end.toFormat('HH:mm')}
                  </p>
                  {b.notes && <p className="mt-1 text-xs text-stone-500">Note: {b.notes}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleDownloadIcs(b.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    <Download className="h-3.5 w-3.5" /> .ics
                  </button>
                  <button
                    onClick={() => handleGoogleCal(b.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Google Cal
                  </button>
                  {canModify && (
                    <>
                      <button
                        onClick={() => openReschedule(b)}
                        className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Reschedule
                      </button>
                      <button
                        onClick={() => handleCancel(b.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Atomic Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl border border-stone-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-lg font-bold text-stone-900">
                Reschedule {rescheduleTarget.service.name}
              </h3>
              <button
                onClick={() => setRescheduleTarget(null)}
                className="text-xs font-semibold text-stone-500 hover:text-stone-900"
              >
                Close
              </button>
            </div>

            <p className="mt-2 text-xs text-stone-500">
              Select a new slot below. Your existing slot is preserved unless the new slot is
              atomically secured.
            </p>

            {loadingSlots ? (
              <div className="mt-4 h-32 animate-pulse rounded-lg bg-stone-100" />
            ) : rescheduleSlots.length === 0 ? (
              <p className="mt-4 text-sm text-stone-500">No open slots in the next 7 days.</p>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-2">
                {rescheduleSlots.slice(0, 24).map((slot) => (
                  <button
                    key={slot.startTimeUtc}
                    onClick={() => confirmReschedule(slot.startTimeUtc)}
                    className="rounded-lg border border-stone-200 px-3 py-2 text-left text-xs font-medium text-stone-800 hover:border-brand-600 hover:bg-brand-50"
                  >
                    <div className="font-semibold">{slot.customerLocalDate}</div>
                    <div>
                      {slot.customerStartTime} – {slot.customerEndTime}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
