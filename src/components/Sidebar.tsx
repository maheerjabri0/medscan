import {
  Activity,
  Cpu,
  FileBarChart2,
  History,
  LayoutDashboard,
  LogIn,
  LogOut,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import type { PageId, User } from '../types/medscan';

interface SidebarProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  user: User | null;
  onLogout: () => void;
  hasActiveScan: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'upload', label: 'Upload X-Ray', icon: Upload },
  { id: 'analysis', label: 'AI Analysis', icon: Activity },
  { id: 'results', label: 'Analysis Results', icon: FileBarChart2 },
  { id: 'history', label: 'Scan History', icon: History },
  { id: 'model', label: 'About Model', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activePage,
  onNavigate,
  user,
  onLogout,
  hasActiveScan,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (page: PageId) => {
    onNavigate(page);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[#0B192C] text-slate-200 select-none">
      {/* Brand header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="28" height="28" rx="6" fill="#0891B2" fillOpacity="0.18" />
            <rect
              x="0.75"
              y="0.75"
              width="26.5"
              height="26.5"
              rx="5.25"
              stroke="#06B6D4"
              strokeOpacity="0.45"
              strokeWidth="1.5"
            />
            <path
              d="M9 14H19M14 9V19"
              stroke="#22D3EE"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M7 10V7H10M18 7H21V10M21 18V21H18M10 21H7V18"
              stroke="#E2E8F0"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-display font-semibold text-[16px] tracking-tight text-white whitespace-nowrap">
            MedScan AI
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav aria-label="Primary navigation" className="flex-1 px-3 py-5 overflow-y-auto navy-scroll">
        <div className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            const disabledHint =
              (item.id === 'results' || item.id === 'analysis') && !hasActiveScan;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  isActive
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'text-slate-300/90 hover:bg-white/[0.06] hover:text-white'
                } ${disabledHint ? 'opacity-75' : ''}`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-cyan-400' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Account link */}
        <div className="mt-6 pt-5 border-t border-white/10">
          {user ? (
            <div className="px-3 py-2 space-y-3">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-white truncate">{user.full_name}</p>
                <p className="text-xs text-slate-400 truncate">{user.email}</p>
                {user.institution ? (
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">{user.institution}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onCloseMobile();
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-200 border border-white/15 hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleSelect('auth')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                activePage === 'auth'
                  ? 'bg-cyan-500/15 text-cyan-300'
                  : 'text-slate-200 hover:bg-white/[0.08]'
              }`}
            >
              <LogIn className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
              <span>Login / Register</span>
            </button>
          )}
        </div>
      </nav>

      {/* Quiet footer note */}
      <div className="px-5 py-4 border-t border-white/10 text-[11px] text-slate-400 leading-relaxed shrink-0">
        Research Prototype · Non-clinical use only
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0 border-r border-slate-200/60">
        {navContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#06101E]/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[85vw] h-full shadow-2xl">
            {navContent}
          </aside>
        </div>
      ) : null}
    </>
  );
}
