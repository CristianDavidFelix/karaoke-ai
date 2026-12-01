import { ReactNode, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Library, Mic2, Users, Trophy, Settings, Plus, ListMusic } from 'lucide-react';
import { clsx } from 'clsx';
import { MiniPlayer } from '@/components/player/MiniPlayer';
import { ProfileSelector } from '@/components/profiles/ProfileSelector';
import { usePlaybackStore } from '@/stores/playbackStore';

interface NavItem {
  to: string;
  icon: typeof Library;
  label: string;
  exact?: boolean;
}

const navItems: NavItem[] = [
  { to: '/', icon: Library, label: 'Biblioteca', exact: true },
  { to: '/queue', icon: ListMusic, label: 'Cola' },
  { to: '/add', icon: Plus, label: 'Agregar canción' },
  { to: '/profiles', icon: Users, label: 'Perfiles' },
  { to: '/leaderboard', icon: Trophy, label: 'Ranking' },
  { to: '/settings', icon: Settings, label: 'Ajustes' },
];

interface MainLayoutProps {
  children: ReactNode;
}

export function MainLayout({ children }: MainLayoutProps) {
  const location = useLocation();
  const currentSong = usePlaybackStore((s) => s.currentSong);
  const [collapsed, setCollapsed] = useState(false);

  function isActive(item: NavItem): boolean {
    if (item.exact) return location.pathname === item.to;
    return location.pathname.startsWith(item.to);
  }

  return (
    <div className="h-full flex overflow-hidden">
      {/* Sidebar */}
      <motion.nav
        className="flex flex-col h-full glass border-r border-white/5 z-10 flex-shrink-0"
        animate={{ width: collapsed ? 72 : 220 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* Logo */}
        <div className="p-4 pb-2 flex items-center gap-3 overflow-hidden">
          <div className="w-10 h-10 rounded-xl gradient-brand flex items-center justify-center flex-shrink-0 neon-glow-purple">
            <Mic2 size={20} className="text-white" />
          </div>
          {!collapsed && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ delay: 0.1 }}
            >
              <div className="font-display font-bold text-white text-lg leading-none">Karaoke</div>
              <div className="text-xs gradient-text font-display font-semibold">con IA</div>
            </motion.div>
          )}
        </div>

        {/* Who is singing — scores are filed under this profile */}
        {!collapsed && (
          <div className="mx-3 mb-4">
            <ProfileSelector />
          </div>
        )}

        {/* Nav items */}
        <div className="flex-1 px-2 space-y-1 overflow-y-auto no-scrollbar">
          {navItems.map((item) => {
            const active = isActive(item);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={clsx(
                  'flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group overflow-hidden',
                  active ? 'text-white' : 'text-white/40 hover:text-white/80 hover:bg-white/5',
                )}
                style={
                  active
                    ? {
                        background: 'rgba(80, 80, 255, 0.15)',
                        border: '1px solid rgba(80, 80, 255, 0.3)',
                      }
                    : {}
                }
              >
                <Icon
                  size={18}
                  className={clsx('flex-shrink-0 transition-colors', active ? 'text-brand-400' : 'text-current')}
                />
                {!collapsed && <span className="font-body text-sm font-medium whitespace-nowrap">{item.label}</span>}
                {active && !collapsed && (
                  <motion.div layoutId="nav-active" className="ml-auto w-1.5 h-1.5 rounded-full bg-brand-400" />
                )}
              </Link>
            );
          })}
        </div>

        {/* Collapse toggle */}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="m-3 p-2 rounded-xl text-white/30 hover:text-white/60 hover:bg-white/5 transition-all flex items-center justify-center"
        >
          <motion.div animate={{ rotate: collapsed ? 0 : 180 }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
              <path
                d="M6 3L11 8L6 13"
                stroke="currentColor"
                strokeWidth="1.5"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </motion.div>
        </button>
      </motion.nav>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Page content */}
        <div className={clsx('flex-1 overflow-y-auto overflow-x-hidden', currentSong ? 'pb-24' : 'pb-4')}>
          {children}
        </div>

        {/* Mini player */}
        {currentSong && <MiniPlayer />}
      </div>
    </div>
  );
}
