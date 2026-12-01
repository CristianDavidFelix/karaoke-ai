import { Routes, Route, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect } from 'react';

import { MainLayout } from '@/components/ui/MainLayout';
import { LibraryPage } from '@/pages/LibraryPage';
import { PlayerPage } from '@/pages/PlayerPage';
import { SongDetailPage } from '@/pages/SongDetailPage';
import { ProfilesPage } from '@/pages/ProfilesPage';
import { LeaderboardPage } from '@/pages/LeaderboardPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { AddSongPage } from '@/pages/AddSongPage';
import { QueuePage } from '@/pages/QueuePage';

import { useSocketStore } from '@/stores/socketStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSocket } from '@/hooks/useSocket';
import { Toaster } from '@/components/ui/Toaster';
import { TitleBar } from '@/components/ui/TitleBar';

const pageVariants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, y: -8, transition: { duration: 0.18 } },
};

export default function App() {
  const location = useLocation();
  const { connect } = useSocketStore();
  const isPlayer = location.pathname.startsWith('/play');

  // Connect socket once
  useEffect(() => {
    connect();
  }, [connect]);

  // Load the saved settings up front: they were only fetched when the Settings
  // page happened to be opened, so the player used the defaults until then.
  useEffect(() => {
    useSettingsStore.getState().load();
  }, []);

  // Settings → Pantalla completa applies to the whole app window. It used to
  // fullscreen only the player and drop back out on leaving it.
  const fullscreen = useSettingsStore((s) => s.loaded && s.settings.fullscreen_default);
  useEffect(() => {
    window.electronAPI?.setFullscreen(fullscreen);
  }, [fullscreen]);

  // Global socket → react-query invalidations
  useSocket();

  return (
    <div className="h-full w-full overflow-hidden bg-surface-950">
      {/* Ambient background */}
      <div className="fixed inset-0 pointer-events-none z-0" aria-hidden>
        <div className="absolute inset-0 bg-mesh-purple opacity-50" />
        <div
          className="absolute top-0 left-1/4 w-96 h-96 rounded-full blur-[128px] opacity-[0.08]"
          style={{ background: 'radial-gradient(circle, #5050ff, transparent)' }}
        />
        <div
          className="absolute bottom-0 right-1/4 w-80 h-80 rounded-full blur-[120px] opacity-[0.06]"
          style={{ background: 'radial-gradient(circle, #ff3d9a, transparent)' }}
        />
      </div>

      {isPlayer ? (
        <Routes location={location}>
          {/* keyed so "next in queue" mounts a fresh player instead of reusing this one's state */}
          <Route path="/play/:songId" element={<PlayerPage key={location.pathname + location.search} />} />
        </Routes>
      ) : (
        <div className="h-full flex flex-col relative">
          <TitleBar />
          <div className="flex-1 min-h-0">
            <MainLayout>
              <AnimatePresence mode="wait">
                <motion.div
                  key={location.pathname}
                  className="h-full"
                  variants={pageVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  <Routes location={location}>
                    <Route path="/" element={<LibraryPage />} />
                    <Route path="/library" element={<LibraryPage />} />
                    <Route path="/song/:id" element={<SongDetailPage />} />
                    <Route path="/add" element={<AddSongPage />} />
                    <Route path="/queue" element={<QueuePage />} />
                    <Route path="/profiles" element={<ProfilesPage />} />
                    <Route path="/leaderboard" element={<LeaderboardPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                  </Routes>
                </motion.div>
              </AnimatePresence>
            </MainLayout>
          </div>
        </div>
      )}

      <Toaster />
    </div>
  );
}
