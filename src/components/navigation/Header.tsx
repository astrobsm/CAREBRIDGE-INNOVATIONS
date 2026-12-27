import { useState, useRef, useEffect, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Menu,
  Search,
  Bell,
  LogOut,
  User,
  Settings,
  ChevronDown,
  Wifi,
  WifiOff,
  CloudOff,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { motion, AnimatePresence } from 'framer-motion';
import { describeConnection } from '../pwa/connectionStatus';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import BackForwardButtons, { clearNavRecord } from './BackForwardButtons';
import { canTeleconsult } from '../../domains/teleconsult/permissions';
import { useTeleconsultAlerts } from '../../domains/teleconsult/alerts/useTeleconsultAlerts';
import { alertLink, alertText, alertTitle } from '../../domains/teleconsult/alerts/alerts';
import { lagosDateTime } from '../../domains/teleconsult/timezone';
// The scan tray reaches the photo, clerking and risk engines (megabytes): it
// loads just after the header appears instead of holding up the first paint.
const ScanTray = lazy(() => import('../../domains/scan-queue/components/ScanTray'));

interface HeaderProps {
  onMenuClick: () => void;
}

export default function Header({ onMenuClick }: HeaderProps) {
  const { user, logout, sessionMode } = useAuth();
  const navigate = useNavigate();
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);

  // Track online status
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (showMobileSearch) mobileSearchRef.current?.focus();
  }, [showMobileSearch]);

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Escape closes the notifications panel and puts the focus back on the bell.
  const bellRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!showNotifications) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowNotifications(false);
      bellRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showNotifications]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/patients?search=${encodeURIComponent(searchQuery.trim())}`);
      setSearchQuery('');
      setShowMobileSearch(false);
    }
  };

  // Honest connectivity: a network alone is not "online" when the session is
  // offline-only or there is no cloud to sync to.
  const connection = describeConnection({
    networkOnline: isOnline,
    sessionMode,
    cloudConfigured: isSupabaseConfigured(),
  });

  // Teleconsultation alerts (bookings, receipts, patient waiting) for the roles that see them.
  const alerts = useTeleconsultAlerts(user?.id ?? null, connection.kind === 'cloud' && canTeleconsult(user?.role, 'view'));

  const handleLogout = () => {
    // The next sign-in starts a fresh Back / Forward record in this tab.
    clearNavRecord();
    logout();
    navigate('/login');
  };

  return (
    <header className="sticky top-0 z-40 bg-gradient-to-r from-white via-white to-indigo-50/30 border-b border-gray-200">
      <div className="flex items-center justify-between gap-1 px-2 py-2 min-[420px]:px-4 sm:py-3 sm:px-6 lg:px-8">
        {/* Left: Menu button, Logo, Back / Forward and Search */}
        <div className="flex items-center gap-0.5 min-[420px]:gap-2 sm:gap-3">
          <button
            onClick={onMenuClick}
            className="lg:hidden p-2 rounded-lg hover:bg-indigo-50 transition-colors"
            title="Open menu"
          >
            <Menu size={24} className="text-indigo-700" />
          </button>

          {/* Mobile Logo - shown only on mobile when sidebar is hidden */}
          <div className="flex items-center gap-2 lg:hidden">
            <img 
              src="/icons/logo.png" 
              alt="AstroHEALTH" 
              className="w-8 h-8 rounded-lg object-contain bg-gradient-to-br from-indigo-50 to-blue-50 p-0.5 shadow-sm ring-1 ring-indigo-100"
            />
            {/* The name only where it fits beside Back / Forward (md up); the logo always shows. */}
            <span className="text-lg font-bold bg-gradient-to-r from-indigo-700 to-blue-600 bg-clip-text text-transparent hidden md:block">
              AstroHEALTH
            </span>
          </div>

          {/* Back / Forward: labelled from sm up, icons only on phones */}
          <BackForwardButtons />

          {/* Search (below lg: icon button opening a full-width field below,
              so the header row keeps room for Back / Forward) */}
          <button
            type="button"
            onClick={() => setShowMobileSearch((v) => !v)}
            className="lg:hidden flex-shrink-0 p-2 rounded-lg hover:bg-indigo-50 transition-colors"
            title="Search patients"
            aria-label="Search patients"
            aria-expanded={showMobileSearch}
            aria-controls="mobile-patient-search"
          >
            <Search size={20} className="text-gray-600" />
          </button>
          <form onSubmit={handleSearch} className="hidden lg:block" role="search">
            <div className="relative">
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search patients..."
                className="w-56 xl:w-80 pl-10 pr-4 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </form>
        </div>

        {/* Right: Status & User Menu */}
        <div className="flex items-center gap-1 min-[420px]:gap-2 sm:gap-4 flex-shrink-0">
          {/* The sync button (spinning arrows) is hidden at the owner's request
              (27 Dec 2026): sync runs on its own, and Settings -> Offline & Sync
              has Re-send all. This status pill shows at every width instead
              (icon only on a phone) so offline is still visible. */}
          <div
            className={`flex items-center gap-2 px-2 sm:px-3 py-1.5 rounded-full text-xs font-medium ${
              connection.kind === 'cloud'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}
            title={connection.detail}
            role="status"
            aria-label={connection.detail}
          >
            {connection.kind === 'cloud' ? <Wifi size={14} /> : connection.kind === 'local' ? <CloudOff size={14} /> : <WifiOff size={14} />}
            <span className="hidden sm:inline">{connection.label}</span>
          </div>

          {/* Scans waiting, ready to confirm or failed (hidden when none) */}
          <Suspense fallback={null}><ScanTray /></Suspense>

          {/* Notifications */}
          <div className="relative" ref={notificationsRef}>
            <button
              ref={bellRef}
              type="button"
              onClick={() => { if (!showNotifications) alerts.markRead(); setShowNotifications(!showNotifications); }}
              className="relative p-2 rounded-lg hover:bg-gray-100"
              title="Notifications"
              aria-label={alerts.unread ? `Notifications, ${alerts.unread} new` : 'Notifications'}
              aria-expanded={showNotifications}
              aria-controls="header-notifications-panel"
              data-testid="header-bell"
            >
              <Bell size={20} className="text-gray-600" aria-hidden="true" />
              {alerts.unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[11px] font-semibold leading-[18px] text-center" data-testid="tc-alerts-count">
                  {alerts.unread > 9 ? '9+' : alerts.unread}
                </span>
              )}
            </button>

            <AnimatePresence>
              {showNotifications && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  className="fixed inset-x-2 top-14 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 mt-2 sm:w-80 bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden"
                  id="header-notifications-panel"
                  role="region"
                  aria-label="Notifications"
                  data-testid="header-notifications"
                >
                  <div className="px-4 py-3 border-b border-gray-200">
                    <h2 className="font-semibold text-gray-900">Notifications</h2>
                  </div>
                  <div className="max-h-96 overflow-y-auto">
                    {alerts.items.length === 0 ? (
                      <div className="px-4 py-8 text-center text-gray-500">
                        <Bell size={32} className="mx-auto mb-2 text-gray-300" aria-hidden="true" />
                        <p className="text-sm">No new notifications</p>
                      </div>
                    ) : (
                      <ul className="divide-y divide-gray-100">
                        {alerts.items.map((a) => (
                          <li key={a.id}>
                            <button
                              type="button"
                              className={`block w-full text-left px-4 py-3 hover:bg-gray-50 ${a.for_me ? 'bg-teal-50/50' : ''}`}
                              onClick={() => { setShowNotifications(false); navigate(alertLink(a)); }}
                              data-testid="tc-alert-item"
                            >
                              <span className="block text-sm font-medium text-gray-900">{alertTitle(a)}</span>
                              <span className="block text-sm text-gray-700 break-words">{alertText(a)}</span>
                              <span className="block text-xs text-gray-500 mt-0.5">{lagosDateTime(a.at)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* User Menu */}
          <div className="relative" ref={userMenuRef}>
            <button
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-gray-100"
            >
              <div className="w-8 h-8 bg-gradient-to-br from-sky-400 to-indigo-500 rounded-full flex items-center justify-center text-white text-sm font-medium">
                {(user?.firstName || '?')[0]}{(user?.lastName || '?')[0]}
              </div>
              <ChevronDown size={16} className="text-gray-500 hidden sm:block" />
            </button>

            <AnimatePresence>
              {showUserMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-gray-200">
                    <p className="font-medium text-gray-900">
                      {user?.firstName} {user?.lastName}
                    </p>
                    <p className="text-sm text-gray-500">{user?.email}</p>
                  </div>
                  <div className="py-2">
                    <button
                      onClick={() => {
                        setShowUserMenu(false);
                        navigate('/settings');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                    >
                      <User size={16} />
                      Profile
                    </button>
                    <button
                      onClick={() => {
                        setShowUserMenu(false);
                        navigate('/settings');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                    >
                      <Settings size={16} />
                      Settings
                    </button>
                  </div>
                  <div className="py-2 border-t border-gray-200">
                    <button
                      onClick={handleLogout}
                      className="w-full flex items-center gap-3 px-4 py-2 text-sm text-red-600 hover:bg-red-50"
                    >
                      <LogOut size={16} />
                      Sign Out
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Phone search field: full width under the header bar */}
      {showMobileSearch && (
        <form id="mobile-patient-search" onSubmit={handleSearch} className="lg:hidden px-4 pb-3" role="search">
          <div className="relative flex items-center gap-2">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              ref={mobileSearchRef}
              type="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setShowMobileSearch(false); }}
              placeholder="Search patients by name, hospital no., phone"
              aria-label="Search patients"
              className="w-full pl-10 pr-4 py-2.5 text-base bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={() => setShowMobileSearch(false)}
              className="p-2 rounded-lg hover:bg-gray-100"
              aria-label="Close search"
            >
              <X size={18} className="text-gray-500" />
            </button>
          </div>
        </form>
      )}
    </header>
  );
}
