import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { Calendar, Check, Plus, Trash2, X } from 'lucide-react';
import { api, Booking, BookingStatus, extractErrorMessage, ProviderProfile, Service } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';

interface AvailabilityRule {
  id?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

interface AvailabilityException {
  id: string;
  date: string;
  isAvailable: boolean;
  startTime?: string | null;
  endTime?: string | null;
  reason?: string | null;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function ProviderDashboardPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'appointments' | 'services' | 'availability' | 'profile'>('appointments');
  const [profile, setProfile] = useState<ProviderProfile | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [todayAppointments, setTodayAppointments] = useState<Booking[]>([]);
  const [stats, setStats] = useState({ bookingsThisWeek: 0, totalBookings: 0, cancellationRate: 0 });
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [exceptions, setExceptions] = useState<AvailabilityException[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [newService, setNewService] = useState({
    name: '',
    description: '',
    durationMinutes: 30,
    bufferMinutes: 10,
    price: 50,
  });

  const [newRule, setNewRule] = useState<AvailabilityRule>({
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '17:00',
    isBreak: false,
  });

  const [newException, setNewException] = useState({
    date: DateTime.now().plus({ days: 1 }).toISODate()!,
    isAvailable: false,
    startTime: '10:00',
    endTime: '14:00',
    reason: 'Holiday / Time Off',
  });

  const tz = user?.timezone || 'UTC';

  const loadAll = async () => {
    try {
      const [dashRes, profRes, availRes] = await Promise.all([
        api.get('/providers/me/dashboard'),
        api.get('/providers/me/profile'),
        api.get('/providers/me/availability'),
      ]);
      setBookings(dashRes.data.bookings);
      setTodayAppointments(dashRes.data.todayAppointments);
      setStats(dashRes.data.stats);
      setProfile(profRes.data.provider);
      setServices(profRes.data.provider.services || []);
      setRules(availRes.data.rules);
      setExceptions(availRes.data.exceptions);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load provider dashboard'));
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleStatusChange = async (bookingId: string, status: BookingStatus) => {
    setError('');
    setSuccess('');
    try {
      await api.patch(`/bookings/${bookingId}/status`, { status });
      setSuccess(`Booking marked as ${status}`);
      loadAll();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/providers/me/services', newService);
      setNewService({ name: '', description: '', durationMinutes: 30, bufferMinutes: 10, price: 50 });
      setSuccess('Service created');
      loadAll();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleDeleteService = async (serviceId: string) => {
    setError('');
    try {
      await api.delete(`/providers/me/services/${serviceId}`);
      loadAll();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSaveRules = async (nextRules: AvailabilityRule[]) => {
    setError('');
    setSuccess('');
    try {
      const res = await api.put<{ rules: AvailabilityRule[] }>('/providers/me/availability/rules', {
        rules: nextRules.map((r) => ({
          dayOfWeek: Number(r.dayOfWeek),
          startTime: r.startTime,
          endTime: r.endTime,
          isBreak: r.isBreak,
        })),
      });
      setRules(res.data.rules);
      setSuccess('Weekly schedule saved');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/providers/me/availability/exceptions', newException);
      setSuccess('Date exception added');
      loadAll();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleDeleteException = async (id: string) => {
    await api.delete(`/providers/me/availability/exceptions/${id}`);
    loadAll();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setError('');
    setSuccess('');
    try {
      await api.put('/providers/me/profile', {
        businessName: profile.businessName,
        category: profile.category,
        bio: profile.bio,
        location: profile.location,
        photoUrl: profile.photoUrl || '',
        minNoticeHours: Number(profile.minNoticeHours),
        maxAdvanceDays: Number(profile.maxAdvanceDays),
        cancellationCutoffHours: Number(profile.cancellationCutoffHours),
      });
      setSuccess('Provider profile updated');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
            Studio Operations
          </p>
          <h1 className="mt-1 font-serif text-3xl text-stone-950">Provider Dashboard</h1>
          <p className="mt-1 text-xs text-stone-500">
            {profile?.businessName}{' '}
            {profile && !profile.isApproved && (
              <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                Pending Admin Approval
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['appointments', 'services', 'availability', 'profile'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold capitalize transition ${
                tab === t
                  ? 'bg-stone-900 text-white'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Stats Strip */}
      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Today&apos;s Appointments</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">{todayAppointments.length}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Bookings This Week</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">{stats.bookingsThisWeek}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Total Bookings</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">{stats.totalBookings}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Cancellation Rate</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">{stats.cancellationRate}%</p>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          {success}
        </div>
      )}

      {tab === 'appointments' && (
        <div className="mt-6 rounded-xl border border-stone-200 bg-white p-6">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-stone-800">
            <Calendar className="h-4 w-4 text-brand-600" />
            Appointments ({tz})
          </h2>
          {bookings.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">No bookings yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-stone-100">
              {bookings.map((b) => {
                const start = DateTime.fromISO(b.startTime).setZone(tz);
                const end = DateTime.fromISO(b.endTime).setZone(tz);
                return (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <StatusBadge status={b.status} />
                        <span className="font-semibold text-stone-900">{b.service.name}</span>
                      </div>
                      <p className="mt-1 text-sm text-stone-600">
                        {start.toFormat('EEE, MMM d, yyyy · HH:mm')} – {end.toFormat('HH:mm')} ·{' '}
                        <strong>{b.customer?.name}</strong> ({b.customer?.email})
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {b.status === 'PENDING' && (
                        <>
                          <button
                            onClick={() => handleStatusChange(b.id, 'CONFIRMED')}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                          >
                            <Check className="h-3.5 w-3.5" /> Confirm
                          </button>
                          <button
                            onClick={() => handleStatusChange(b.id, 'CANCELLED')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <X className="h-3.5 w-3.5" /> Decline
                          </button>
                        </>
                      )}
                      {b.status === 'CONFIRMED' && (
                        <>
                          <button
                            onClick={() => handleStatusChange(b.id, 'COMPLETED')}
                            className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
                          >
                            Complete
                          </button>
                          <button
                            onClick={() => handleStatusChange(b.id, 'NO_SHOW')}
                            className="rounded-lg border border-stone-200 bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-200"
                          >
                            No-Show
                          </button>
                          <button
                            onClick={() => handleStatusChange(b.id, 'CANCELLED')}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'services' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateService}
            className="h-fit space-y-4 rounded-xl border border-stone-200 bg-white p-6 lg:col-span-5"
          >
            <h2 className="text-base font-bold text-stone-900">Add Service</h2>
            <input
              required
              placeholder="Service name"
              value={newService.name}
              onChange={(e) => setNewService({ ...newService, name: e.target.value })}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <textarea
              placeholder="Description"
              value={newService.description}
              onChange={(e) => setNewService({ ...newService, description: e.target.value })}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-stone-600">Duration (m)</label>
                <input
                  type="number"
                  min={5}
                  value={newService.durationMinutes}
                  onChange={(e) =>
                    setNewService({ ...newService, durationMinutes: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600">Buffer (m)</label>
                <input
                  type="number"
                  min={0}
                  value={newService.bufferMinutes}
                  onChange={(e) =>
                    setNewService({ ...newService, bufferMinutes: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600">Price (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={newService.price}
                  onChange={(e) => setNewService({ ...newService, price: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-stone-900 py-2.5 text-sm font-semibold text-white hover:bg-stone-800"
            >
              <Plus className="h-4 w-4" /> Create Service
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {services.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-xl border border-stone-200 bg-white p-5"
              >
                <div>
                  <h3 className="font-bold text-stone-900">{s.name}</h3>
                  <p className="text-xs text-stone-500">
                    {s.durationMinutes} min (+{s.bufferMinutes} min buffer) · PKR {s.price.toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() => handleDeleteService(s.id)}
                  className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'availability' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-bold text-stone-900">Weekly Recurring Hours</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              <select
                value={newRule.dayOfWeek}
                onChange={(e) => setNewRule({ ...newRule, dayOfWeek: Number(e.target.value) })}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm"
              >
                {DAYS.map((d, idx) => (
                  <option key={d} value={idx}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="time"
                value={newRule.startTime}
                onChange={(e) => setNewRule({ ...newRule, startTime: e.target.value })}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm"
              />
              <input
                type="time"
                value={newRule.endTime}
                onChange={(e) => setNewRule({ ...newRule, endTime: e.target.value })}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm"
              />
              <label className="inline-flex items-center gap-1 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={newRule.isBreak}
                  onChange={(e) => setNewRule({ ...newRule, isBreak: e.target.checked })}
                />
                Break
              </label>
              <button
                onClick={() => handleSaveRules([...rules, newRule])}
                className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
              >
                Add Range
              </button>
            </div>

            <div className="mt-4 divide-y divide-stone-100">
              {rules.map((r, idx) => (
                <div key={idx} className="flex items-center justify-between py-2.5 text-sm">
                  <span>
                    <strong>{DAYS[r.dayOfWeek]}</strong>: {r.startTime} – {r.endTime}{' '}
                    {r.isBreak && (
                      <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
                        Break
                      </span>
                    )}
                  </span>
                  <button
                    onClick={() => handleSaveRules(rules.filter((_, i) => i !== idx))}
                    className="text-xs text-rose-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-bold text-stone-900">Holidays & Date Exceptions</h2>
            <form onSubmit={handleAddException} className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <input
                  type="date"
                  value={newException.date}
                  onChange={(e) => setNewException({ ...newException, date: e.target.value })}
                  className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm"
                />
                <input
                  placeholder="Reason (e.g. Holiday)"
                  value={newException.reason}
                  onChange={(e) => setNewException({ ...newException, reason: e.target.value })}
                  className="flex-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Add Day Off
                </button>
              </div>
            </form>

            <div className="mt-4 divide-y divide-stone-100">
              {exceptions.map((ex) => (
                <div key={ex.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span>
                    <strong>{ex.date}</strong> · {ex.isAvailable ? `${ex.startTime}-${ex.endTime}` : 'Day Off'}{' '}
                    {ex.reason && <span className="text-stone-500">({ex.reason})</span>}
                  </span>
                  <button
                    onClick={() => handleDeleteException(ex.id)}
                    className="text-xs text-rose-600 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'profile' && profile && (
        <form
          onSubmit={handleSaveProfile}
          className="mt-6 max-w-2xl space-y-4 rounded-xl border border-stone-200 bg-white p-6"
        >
          <h2 className="text-base font-bold text-stone-900">Business Profile & Booking Policies</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-stone-600">Business Name</label>
              <input
                value={profile.businessName}
                onChange={(e) => setProfile({ ...profile, businessName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Category</label>
              <input
                value={profile.category}
                onChange={(e) => setProfile({ ...profile, category: e.target.value })}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600">Location</label>
            <input
              value={profile.location}
              onChange={(e) => setProfile({ ...profile, location: e.target.value })}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600">Bio</label>
            <textarea
              rows={3}
              value={profile.bio}
              onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="text-xs font-medium text-stone-600">Min Notice (hours)</label>
              <input
                type="number"
                min={0}
                value={profile.minNoticeHours}
                onChange={(e) => setProfile({ ...profile, minNoticeHours: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Max Advance (days)</label>
              <input
                type="number"
                min={1}
                value={profile.maxAdvanceDays}
                onChange={(e) => setProfile({ ...profile, maxAdvanceDays: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Cancel Cutoff (hours)</label>
              <input
                type="number"
                min={0}
                value={profile.cancellationCutoffHours}
                onChange={(e) =>
                  setProfile({ ...profile, cancellationCutoffHours: Number(e.target.value) })
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            className="rounded-lg bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-stone-800"
          >
            Save Profile
          </button>
        </form>
      )}
    </div>
  );
}
