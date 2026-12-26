import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { api, Booking, extractErrorMessage, User } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export function AdminDashboardPage() {
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalProviders: 0,
    pendingProviders: 0,
    totalBookings: 0,
    confirmedBookings: 0,
    cancelledBookings: 0,
    completedBookings: 0,
  });
  const [users, setUsers] = useState<User[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState('');

  const loadAdminData = async () => {
    try {
      const [statsRes, usersRes, bookingsRes] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/users'),
        api.get('/admin/bookings'),
      ]);
      setStats(statsRes.data.stats);
      setUsers(usersRes.data.users);
      setBookings(bookingsRes.data.bookings);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load admin dashboard'));
    }
  };

  useEffect(() => {
    loadAdminData();
  }, []);

  const handleApproveProvider = async (providerId: string, isApproved: boolean) => {
    try {
      await api.patch(`/admin/providers/${providerId}/approve`, { isApproved });
      loadAdminData();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex items-center gap-2.5 border-b border-stone-200 pb-6">
        <ShieldCheck className="h-6 w-6 text-brand-600" />
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
            Platform Governance
          </p>
          <h1 className="font-serif text-3xl text-stone-950">Admin Dashboard</h1>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Total Users</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">{stats.totalUsers}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Providers (Pending)</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">
            {stats.totalProviders}{' '}
            <span className="font-sans text-sm font-semibold text-amber-600">
              ({stats.pendingProviders})
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Total Bookings</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">{stats.totalBookings}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">Confirmed / Completed</p>
          <p className="mt-1 font-serif text-3xl text-stone-950">
            {stats.confirmedBookings} / {stats.completedBookings}
          </p>
        </div>
      </div>

      <div className="mt-8 rounded-xl border border-stone-200 bg-white p-6">
        <h2 className="text-base font-bold text-stone-900">Users & Provider Approvals</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Provider Business</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 pr-4 font-medium text-stone-900">{u.name}</td>
                  <td className="py-3 pr-4 text-stone-600">{u.email}</td>
                  <td className="py-3 pr-4">
                    <span className="rounded bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-700">
                      {u.role}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-stone-600">
                    {u.providerProfile ? (
                      <span>
                        {u.providerProfile.businessName} ({u.providerProfile.category})
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-3">
                    {u.providerProfile && (
                      <button
                        onClick={() =>
                          handleApproveProvider(
                            u.providerProfile!.id,
                            !u.providerProfile!.isApproved,
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold ${
                          u.providerProfile.isApproved
                            ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                        }`}
                      >
                        {u.providerProfile.isApproved ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approved (Revoke)
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3.5 w-3.5" /> Approve Provider
                          </>
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-8 rounded-xl border border-stone-200 bg-white p-6">
        <h2 className="text-base font-bold text-stone-900">Recent Platform Bookings</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Service</th>
                <th className="py-2 pr-4">Provider</th>
                <th className="py-2 pr-4">Customer</th>
                <th className="py-2">Start (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td className="py-3 pr-4">
                    <StatusBadge status={b.status} />
                  </td>
                  <td className="py-3 pr-4 font-medium text-stone-900">{b.service.name}</td>
                  <td className="py-3 pr-4 text-stone-600">{b.provider.businessName}</td>
                  <td className="py-3 pr-4 text-stone-600">{b.customer?.name}</td>
                  <td className="py-3 text-stone-500">
                    {DateTime.fromISO(b.startTime, { zone: 'utc' }).toFormat('yyyy-MM-dd HH:mm')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
