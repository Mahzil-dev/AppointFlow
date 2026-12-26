import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DateTime } from 'luxon';
import { CalendarPlus, CheckCircle2, Download, ExternalLink } from 'lucide-react';
import { api, Booking, extractErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';

export function BookingConfirmationPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [googleUrl, setGoogleUrl] = useState<string>('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    api
      .get<{ booking: Booking }>(`/bookings/${id}`)
      .then((res) => setBooking(res.data.booking))
      .catch((err) => setError(extractErrorMessage(err, 'Could not load booking')));

    api
      .get<{ url: string }>(`/bookings/${id}/google-calendar`)
      .then((res) => setGoogleUrl(res.data.url))
      .catch(() => {});
  }, [id]);

  const handleDownloadIcs = async () => {
    if (!booking) return;
    const res = await api.get(`/bookings/${booking.id}/ics`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = `appointment-${booking.id}.ics`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  if (error) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-700">{error}</div>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="h-64 animate-pulse rounded-xl bg-stone-200" />
      </div>
    );
  }

  const tz = user?.timezone || booking.customer?.timezone || 'UTC';
  const localStart = DateTime.fromISO(booking.startTime).setZone(tz);
  const localEnd = DateTime.fromISO(booking.endTime).setZone(tz);

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-stone-200 bg-white p-8">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-serif text-3xl text-stone-950">Appointment Scheduled</h1>
          <p className="mt-1 text-xs text-stone-500">
            Reference <span className="font-mono">{booking.id}</span>
          </p>
          <div className="mt-3">
            <StatusBadge status={booking.status} />
          </div>
        </div>

        <dl className="mt-8 divide-y divide-stone-100 border-t border-b border-stone-200 text-sm">
          <div className="flex justify-between py-3.5">
            <dt className="text-stone-500">Provider</dt>
            <dd className="font-semibold text-stone-900">{booking.provider.businessName}</dd>
          </div>
          <div className="flex justify-between py-3.5">
            <dt className="text-stone-500">Service</dt>
            <dd className="font-semibold text-stone-900">
              {booking.service.name} ({booking.service.durationMinutes} min)
            </dd>
          </div>
          <div className="flex justify-between py-3.5">
            <dt className="text-stone-500">Date & Time ({tz})</dt>
            <dd className="font-semibold text-stone-900">
              {localStart.toFormat('EEE, MMM d, yyyy')} · {localStart.toFormat('HH:mm')} –{' '}
              {localEnd.toFormat('HH:mm')}
            </dd>
          </div>
          <div className="flex justify-between py-3.5">
            <dt className="text-stone-500">Total</dt>
            <dd className="font-semibold text-stone-900">PKR {booking.totalPrice.toLocaleString()}</dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            onClick={handleDownloadIcs}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
          >
            <Download className="h-4 w-4" />
            Download .ics
          </button>

          {googleUrl && (
            <a
              href={googleUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <CalendarPlus className="h-4 w-4" />
              Add to Google Calendar
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        <div className="mt-6 text-center">
          <Link
            to="/my-bookings"
            className="inline-block rounded-lg bg-stone-900 px-6 py-2.5 text-xs font-semibold text-white hover:bg-stone-800"
          >
            View My Bookings
          </Link>
        </div>
      </div>
    </div>
  );
}
