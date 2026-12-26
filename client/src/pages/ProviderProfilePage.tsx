import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DateTime } from 'luxon';
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import {
  api,
  Booking,
  extractErrorMessage,
  GeneratedSlot,
  ProviderProfile,
  Service,
} from '../services/api';
import { useAuth } from '../context/AuthContext';
import { COMMON_TIMEZONES, getBrowserTimezone } from '../data/timezones';

export function ProviderProfilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [viewMode, setViewMode] = useState<'week' | 'day'>('week');
  const [timezone, setTimezone] = useState<string>(user?.timezone || getBrowserTimezone());
  const [anchorDate, setAnchorDate] = useState<string>(
    DateTime.now().setZone(timezone).toISODate()!,
  );
  const [slots, setSlots] = useState<GeneratedSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [selectedSlot, setSelectedSlot] = useState<GeneratedSlot | null>(null);
  const [holdId, setHoldId] = useState<string | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user?.timezone) setTimezone(user.timezone);
  }, [user?.timezone]);

  useEffect(() => {
    if (!id) return;
    api
      .get<{ provider: ProviderProfile }>(`/providers/${id}`)
      .then((res) => {
        setProvider(res.data.provider);
        if (res.data.provider.services && res.data.provider.services.length > 0) {
          setSelectedService(res.data.provider.services[0]);
        }
      })
      .catch((err) => setError(extractErrorMessage(err, 'Provider not found')));
  }, [id]);

  const { startDate, endDate, daysInView } = useMemo(() => {
    const start = DateTime.fromISO(anchorDate, { zone: timezone });
    const count = viewMode === 'week' ? 7 : 1;
    const days = Array.from({ length: count }, (_, i) => start.plus({ days: i }).toISODate()!);
    return {
      startDate: days[0],
      endDate: days[days.length - 1],
      daysInView: days,
    };
  }, [anchorDate, viewMode, timezone]);

  useEffect(() => {
    if (!id || !selectedService) return;
    setLoadingSlots(true);
    setError('');
    api
      .get<{ slots: GeneratedSlot[] }>(`/providers/${id}/slots`, {
        params: {
          serviceId: selectedService.id,
          startDate,
          endDate,
          timezone,
        },
      })
      .then((res) => setSlots(res.data.slots))
      .catch((err) => setError(extractErrorMessage(err, 'Failed to load slots')))
      .finally(() => setLoadingSlots(false));
  }, [id, selectedService, startDate, endDate, timezone]);

  useEffect(() => {
    if (!holdExpiresAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((holdExpiresAt - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0) {
        setHoldId(null);
        setSelectedSlot(null);
        setHoldExpiresAt(null);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [holdExpiresAt]);

  const handleSelectSlot = async (slot: GeneratedSlot) => {
    if (!slot.available || !provider || !selectedService) return;
    if (!user) {
      navigate('/login');
      return;
    }
    if (user.role !== 'CUSTOMER') {
      setError('Please sign in with a Customer account to book appointments.');
      return;
    }

    setError('');
    try {
      const res = await api.post<{ hold: { id: string; expiresAt: string } }>('/bookings/holds', {
        providerId: provider.id,
        serviceId: selectedService.id,
        startTimeUtc: slot.startTimeUtc,
      });
      setSelectedSlot(slot);
      setHoldId(res.data.hold.id);
      setHoldExpiresAt(new Date(res.data.hold.expiresAt).getTime());
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not hold this slot'));
    }
  };

  const handleConfirmBooking = async () => {
    if (!provider || !selectedService || !selectedSlot) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await api.post<{ booking: Booking }>('/bookings', {
        providerId: provider.id,
        serviceId: selectedService.id,
        startTimeUtc: selectedSlot.startTimeUtc,
        holdId: holdId ?? undefined,
        notes: notes.trim() || undefined,
      });
      navigate(`/bookings/${res.data.booking.id}/confirmation`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Booking failed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (!provider) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-700">{error}</div>
        ) : (
          <div className="h-64 animate-pulse rounded-xl bg-stone-200" />
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to directory
      </Link>

      <div className="mt-5 grid gap-8 lg:grid-cols-12">
        {/* Left Column: Provider Info & Service Selection */}
        <div className="space-y-6 lg:col-span-4">
          <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
            {provider.photoUrl && (
              <img
                src={provider.photoUrl}
                alt={provider.businessName}
                className="h-44 w-full object-cover"
              />
            )}
            <div className="p-5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-600">
                {provider.category}
              </span>
              <h1 className="mt-1 font-serif text-3xl text-stone-950">{provider.businessName}</h1>
              {provider.user && (
                <p className="text-xs font-medium text-stone-500">With {provider.user.name}</p>
              )}
              <p className="mt-3 text-sm leading-relaxed text-stone-600">{provider.bio}</p>
              {provider.location && (
                <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-stone-500">
                  <MapPin className="h-3.5 w-3.5 text-stone-400" />
                  {provider.location}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-100 pt-3 text-[11px] text-stone-500">
                <span className="rounded bg-stone-100 px-2 py-1">
                  Min notice: <strong>{provider.minNoticeHours}h</strong>
                </span>
                <span className="rounded bg-stone-100 px-2 py-1">
                  Free cancel: <strong>{provider.cancellationCutoffHours}h</strong> prior
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
              1. Choose Service
            </h2>
            {provider.services?.map((srv) => {
              const active = selectedService?.id === srv.id;
              return (
                <button
                  key={srv.id}
                  onClick={() => {
                    setSelectedService(srv);
                    setSelectedSlot(null);
                    setHoldId(null);
                    setHoldExpiresAt(null);
                  }}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    active
                      ? 'border-stone-900 bg-white ring-1 ring-stone-900'
                      : 'border-stone-200 bg-white hover:border-stone-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-stone-900">{srv.name}</span>
                    <span className="font-bold text-stone-900">PKR {srv.price.toLocaleString()}</span>
                  </div>
                  {srv.description && (
                    <p className="mt-1 text-xs text-stone-500">{srv.description}</p>
                  )}
                  <div className="mt-2 flex items-center gap-3 text-xs text-stone-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {srv.durationMinutes} min
                    </span>
                    {srv.bufferMinutes > 0 && <span>+{srv.bufferMinutes}m buffer</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedSlot && selectedService && (
            <div className="rounded-xl border-2 border-brand-600 bg-white p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-stone-900">Complete Reservation</h3>
                {secondsLeft > 0 && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    Hold {Math.floor(secondsLeft / 60)}:
                    {String(secondsLeft % 60).padStart(2, '0')}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm font-medium text-stone-800">{selectedService.name}</p>
              <p className="text-xs text-stone-600">
                {selectedSlot.customerLocalDate} · {selectedSlot.customerStartTime} –{' '}
                {selectedSlot.customerEndTime} ({timezone})
              </p>

              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Optional notes or reason for visit..."
                className="mt-3 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
              />

              <button
                onClick={handleConfirmBooking}
                disabled={submitting}
                className="mt-3 w-full rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50"
              >
                {submitting ? 'Confirming...' : `Confirm Booking · PKR ${selectedService.price.toLocaleString()}`}
              </button>
            </div>
          )}
        </div>

        {/* Right Column: Interactive Day / Week Slot Matrix */}
        <div className="lg:col-span-8">
          <div className="rounded-xl border border-stone-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-brand-600" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-stone-800">
                  2. Select Date & Time
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs">
                  <Globe className="h-3.5 w-3.5 text-stone-400" />
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="bg-transparent font-medium text-stone-700 focus:outline-none"
                  >
                    {COMMON_TIMEZONES.includes(timezone) ? null : (
                      <option value={timezone}>{timezone}</option>
                    )}
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs font-medium">
                  <button
                    onClick={() => setViewMode('day')}
                    className={`rounded-md px-3 py-1 ${
                      viewMode === 'day' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'
                    }`}
                  >
                    Day
                  </button>
                  <button
                    onClick={() => setViewMode('week')}
                    className={`rounded-md px-3 py-1 ${
                      viewMode === 'week' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'
                    }`}
                  >
                    Week
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() =>
                      setAnchorDate(
                        DateTime.fromISO(anchorDate)
                          .minus({ days: viewMode === 'week' ? 7 : 1 })
                          .toISODate()!,
                      )
                    }
                    className="rounded-lg border border-stone-200 p-1.5 hover:bg-stone-50"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() =>
                      setAnchorDate(
                        DateTime.fromISO(anchorDate)
                          .plus({ days: viewMode === 'week' ? 7 : 1 })
                          .toISODate()!,
                      )
                    }
                    className="rounded-lg border border-stone-200 p-1.5 hover:bg-stone-50"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {loadingSlots ? (
              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <div key={i} className="h-10 animate-pulse rounded-lg bg-stone-100" />
                ))}
              </div>
            ) : (
              <div
                className={`mt-5 grid gap-3 ${
                  viewMode === 'week' ? 'sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4' : 'grid-cols-1'
                }`}
              >
                {daysInView.map((dayStr) => {
                  const daySlots = slots.filter((s) => s.customerLocalDate === dayStr);
                  const label = DateTime.fromISO(dayStr).toFormat('EEE, MMM d');
                  return (
                    <div key={dayStr} className="rounded-lg border border-stone-200/80 bg-[#FAF9F6] p-3">
                      <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                        {label}
                      </h3>
                      {daySlots.length === 0 ? (
                        <p className="text-xs text-stone-400">No slots</p>
                      ) : (
                        <div className="space-y-3">
                          {daySlots.some((s) => Number(s.customerStartTime.split(':')[0]) < 12) && (
                            <div>
                              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                Morning
                              </p>
                              <div className="flex flex-col gap-1.5">
                                {daySlots
                                  .filter((s) => Number(s.customerStartTime.split(':')[0]) < 12)
                                  .map((slot) => {
                                    const isSelected =
                                      selectedSlot?.startTimeUtc === slot.startTimeUtc;
                                    return (
                                      <button
                                        key={slot.startTimeUtc}
                                        disabled={!slot.available}
                                        onClick={() => handleSelectSlot(slot)}
                                        title={slot.reason || 'Available'}
                                        className={`rounded-md px-2.5 py-2 text-xs font-semibold transition ${
                                          isSelected
                                            ? 'bg-stone-900 text-white'
                                            : slot.available
                                              ? 'border border-stone-200 bg-white text-stone-800 hover:border-brand-600 hover:text-brand-700'
                                              : 'cursor-not-allowed bg-stone-100 text-stone-400 line-through'
                                        }`}
                                      >
                                        {slot.customerStartTime} – {slot.customerEndTime}
                                      </button>
                                    );
                                  })}
                              </div>
                            </div>
                          )}

                          {daySlots.some((s) => Number(s.customerStartTime.split(':')[0]) >= 12) && (
                            <div>
                              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                Afternoon
                              </p>
                              <div className="flex flex-col gap-1.5">
                                {daySlots
                                  .filter((s) => Number(s.customerStartTime.split(':')[0]) >= 12)
                                  .map((slot) => {
                                    const isSelected =
                                      selectedSlot?.startTimeUtc === slot.startTimeUtc;
                                    return (
                                      <button
                                        key={slot.startTimeUtc}
                                        disabled={!slot.available}
                                        onClick={() => handleSelectSlot(slot)}
                                        title={slot.reason || 'Available'}
                                        className={`rounded-md px-2.5 py-2 text-xs font-semibold transition ${
                                          isSelected
                                            ? 'bg-stone-900 text-white'
                                            : slot.available
                                              ? 'border border-stone-200 bg-white text-stone-800 hover:border-brand-600 hover:text-brand-700'
                                              : 'cursor-not-allowed bg-stone-100 text-stone-400 line-through'
                                        }`}
                                      >
                                        {slot.customerStartTime} – {slot.customerEndTime}
                                      </button>
                                    );
                                  })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
