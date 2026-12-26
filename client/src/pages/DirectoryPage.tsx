import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, MapPin, Search, Sparkles } from 'lucide-react';
import { api, ProviderProfile } from '../services/api';

const CATEGORIES = ['All', 'Clinic', 'Salon', 'Tutor', 'Consultant'];

export function DirectoryPage() {
  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api
      .get<{ providers: ProviderProfile[] }>('/providers', {
        params: {
          search: search.trim() || undefined,
          category: category !== 'All' ? category : undefined,
        },
      })
      .then((res) => {
        if (active) setProviders(res.data.providers);
      })
      .catch(() => {
        if (active) {
          setProviders([]);
          setError('Unable to reach booking server. Ensure the API is running.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [search, category]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Dark Architectural Hero */}
      <div className="relative overflow-hidden rounded-2xl bg-stone-900 px-6 py-10 text-stone-50 shadow-sm sm:px-10 sm:py-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage: 'radial-gradient(#e7e5e4 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />
        <div className="relative flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-stone-700 bg-stone-800/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              <Sparkles className="h-3 w-3" />
              Timezone-synced · Zero double-booking
            </div>
            <h1 className="mt-4 font-serif text-4xl leading-tight tracking-tight text-white sm:text-5xl">
              Book appointments with vetted clinics, studios, and advisors.
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-stone-300 sm:text-base">
              Pick a specialist, choose a service, and lock in a real-time slot converted to your
              exact local timezone with instant 5-minute reservation holds.
            </p>
          </div>

          <div className="w-full lg:w-96">
            <div className="rounded-xl border border-stone-700/80 bg-stone-800/70 p-2 backdrop-blur">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-stone-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search doctor, studio, tutor, city..."
                  className="w-full rounded-lg bg-white py-2.5 pl-10 pr-4 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
                category === cat
                  ? 'bg-stone-900 text-white shadow-sm'
                  : 'border border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:text-stone-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <p className="text-xs font-medium text-stone-500">
          Showing <strong className="text-stone-900">{providers.length}</strong> verified{' '}
          {providers.length === 1 ? 'provider' : 'providers'}
        </p>
      </div>

      {error && (
        <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Provider Cards */}
      {loading ? (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-64 animate-pulse rounded-2xl border border-stone-200 bg-stone-100" />
          ))}
        </div>
      ) : providers.length === 0 && !error ? (
        <div className="mt-12 rounded-2xl border border-dashed border-stone-300 bg-white p-12 text-center">
          <p className="text-base font-semibold text-stone-800">No providers matched your search.</p>
          <p className="mt-1 text-sm text-stone-500">Try selecting &ldquo;All&rdquo; or clearing your search.</p>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {providers.map((provider) => (
            <Link
              key={provider.id}
              to={`/providers/${provider.id}`}
              className="group flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-stone-400 hover:shadow-md sm:flex-row"
            >
              <div className="relative h-52 w-full shrink-0 overflow-hidden bg-stone-200 sm:h-auto sm:w-56">
                {provider.photoUrl ? (
                  <img
                    src={provider.photoUrl}
                    alt={provider.businessName}
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-stone-200 font-serif text-4xl text-stone-500">
                    {provider.businessName.charAt(0)}
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-stone-950/50 via-transparent to-transparent sm:hidden" />
                <span className="absolute left-3 top-3 rounded-md bg-white/95 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-stone-900 shadow-sm backdrop-blur">
                  {provider.category}
                </span>
              </div>

              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-lg font-bold text-stone-950 group-hover:text-brand-600">
                          {provider.businessName}
                        </h2>
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-600" />
                      </div>
                      {provider.user && (
                        <p className="text-xs font-medium text-stone-500">{provider.user.name}</p>
                      )}
                    </div>
                  </div>

                  <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-stone-600">
                    {provider.bio}
                  </p>

                  {provider.services && provider.services.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {provider.services.slice(0, 2).map((srv) => (
                        <div
                          key={srv.id}
                          className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-semibold text-stone-800">{srv.name}</span>
                          <span className="ml-1.5 text-stone-500">
                            {srv.durationMinutes}m · <strong className="text-stone-900">PKR {srv.price.toLocaleString()}</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-stone-100 pt-3.5 text-xs">
                  <span className="inline-flex items-center gap-1 truncate text-stone-500">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                    <span className="truncate">{provider.location || 'Online'}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 font-semibold text-white transition group-hover:bg-brand-600">
                    <Clock className="h-3.5 w-3.5" />
                    View Times
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
