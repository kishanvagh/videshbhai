import { NavLink } from 'react-router-dom';
import { LayoutDashboard, ShoppingBag, CreditCard, ArrowLeftRight, Users, BarChart3, TrendingUp, Settings, LogOut, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLayout } from './AppLayout';

const navItems = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/sold-items', icon: ShoppingBag, label: 'Sold Items' },
  { to: '/payments', icon: CreditCard, label: 'Payments' },
  { to: '/rate-cut', icon: ArrowLeftRight, label: 'Rate-Cut' },
  { to: '/parties', icon: Users, label: 'Parties' },
  { to: '/reports', icon: BarChart3, label: 'Reports' },
  { to: '/profit', icon: TrendingUp, label: 'Profit' },
  { to: '/settings', icon: Settings, label: 'Settings' },
];

export default function Sidebar() {
  const { user, logoutUser } = useAuth();
  const { mobileNavOpen, setMobileNavOpen } = useLayout();

  return (
    <>
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-30 lg:hidden transition-opacity"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`w-64 h-screen bg-navy-800 text-white border-r border-white/10 flex flex-col fixed left-0 top-0 z-40 transition-transform duration-200 ease-out ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white p-1 flex items-center justify-center shadow-sm ring-1 ring-white/20 shrink-0 overflow-hidden">
              <img
                src="/logo.jpg"
                alt={user?.businessName || 'Amber Jewels'}
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-white text-sm leading-tight truncate">
                {user?.businessName || 'Amber Jewels'}
              </p>
              <p className="text-[11px] font-medium text-gold-300/80 tracking-wide">
                Bullion &amp; FX Ledger
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Navigation
          </p>
          {navItems.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) =>
                `group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                  isActive
                    ? 'bg-white/10 text-white font-semibold ring-1 ring-white/15 shadow-sm'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    size={18}
                    className={`shrink-0 transition-colors ${
                      isActive ? 'text-gold-400' : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  />
                  <span className="truncate">{label}</span>
                  {isActive && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-gold-400" />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* User Footer */}
        <div className="p-3.5 border-t border-white/10 bg-navy-900/50 shrink-0">
          <div className="flex items-center gap-3 px-2 py-2 rounded-xl bg-white/5 mb-2">
            <div className="w-8 h-8 rounded-full bg-gold-500/20 border border-gold-400/30 flex items-center justify-center shrink-0">
              <span className="text-gold-300 text-xs font-bold">
                {user?.name?.charAt(0)?.toUpperCase() || 'U'}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white text-xs font-medium truncate">{user?.name || 'User'}</p>
              <p className="text-slate-400 text-[11px] truncate">{user?.email || ''}</p>
            </div>
          </div>
          <button
            onClick={logoutUser}
            className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-slate-300 hover:text-red-300 hover:bg-red-500/10 text-xs font-medium transition-colors w-full"
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
