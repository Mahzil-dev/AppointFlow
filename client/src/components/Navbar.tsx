import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Shield, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navLink = (to: string, label: string) => {
    const active = location.pathname === to;
    return (
      <Link
        to={to}
        className={`text-sm font-medium transition ${
          active ? 'text-stone-950 underline decoration-brand-600 decoration-2 underline-offset-8' : 'text-stone-600 hover:text-stone-950'
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/90 bg-[#FAF9F6]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-900 text-xs font-bold tracking-tight text-white">
            AF
          </span>
          <span className="font-serif text-2xl tracking-tight text-stone-900">AppointFlow</span>
        </Link>

        <nav className="flex items-center gap-5 sm:gap-7">
          {navLink('/', 'Directory')}

          {user?.role === 'CUSTOMER' && navLink('/my-bookings', 'My Bookings')}
          {user?.role === 'PROVIDER' && navLink('/provider/dashboard', 'Studio Dashboard')}
          {user?.role === 'ADMIN' && (
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-700 hover:text-stone-950"
            >
              <Shield className="h-3.5 w-3.5 text-brand-600" />
              Admin
            </Link>
          )}

          {user ? (
            <div className="flex items-center gap-2.5 border-l border-stone-200 pl-4 sm:pl-6">
              <Link
                to="/profile"
                className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 transition hover:border-stone-300"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="hidden sm:inline">{user.name}</span>
              </Link>
              <button
                onClick={handleLogout}
                className="rounded-full p-1.5 text-stone-500 transition hover:bg-stone-200/60 hover:text-stone-900"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3 border-l border-stone-200 pl-4 sm:pl-6">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-700 hover:text-stone-950"
              >
                <UserIcon className="h-4 w-4" />
                Sign in
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-stone-800"
              >
                Get Started
              </Link>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
