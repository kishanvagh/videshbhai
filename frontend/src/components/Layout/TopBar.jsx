import { Menu, Calendar } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLayout } from './AppLayout';

export default function TopBar({ title, subtitle, children }) {
  useAuth();
  const { setMobileNavOpen } = useLayout();

  return (
    <header className="min-h-16 bg-white/85 backdrop-blur-md border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5 sticky top-0 z-20">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="lg:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
          aria-label="Open navigation menu"
        >
          <Menu size={20} />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 truncate">
            {title}
          </h1>
          {subtitle && (
            <p className="text-xs text-slate-500 truncate">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
        {children}
        <span className="hidden xl:inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 bg-slate-100/80 border border-slate-200/70 px-3 py-1.5 rounded-lg">
          <Calendar size={13} className="text-slate-400" />
          {new Date().toLocaleDateString('en-IN', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}
        </span>
      </div>
    </header>
  );
}
