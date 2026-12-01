import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/utils/api';
import { usePlaybackStore } from '@/stores/playbackStore';
import { ProfileAvatar } from './ProfileAvatar';
import type { Profile } from '@/types';

export function ProfileSelector() {
  const [open, setOpen] = useState(false);
  const { profileId, setProfileId } = usePlaybackStore();

  const { data: profiles = [] } = useQuery<Profile[]>({
    queryKey: ['profiles'],
    queryFn: () => api.get('/api/profiles').then((r) => r.data),
  });

  const active = profiles.find((p) => p.id === profileId) ?? profiles[0];

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 panel rounded-xl px-3 py-2 hover:bg-white/[0.08] transition-all"
      >
        {active && (
          <>
            <div
              className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-display font-bold text-white"
              style={{ backgroundColor: active.color }}
            >
              {active.name[0]}
            </div>
            <span className="text-sm font-body text-white/80">{active.name}</span>
          </>
        )}
        <ChevronDown size={14} className={`text-white/60 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="absolute top-full mt-2 right-0 panel-raised rounded-xl overflow-hidden z-50 w-44 shadow-xl"
            initial={{ opacity: 0, y: -8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.95 }}
            transition={{ duration: 0.18 }}
          >
            {profiles.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setProfileId(p.id);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-all ${
                  p.id === profileId ? 'bg-brand-500/15' : 'hover:bg-white/5'
                }`}
              >
                <ProfileAvatar profile={p} size="sm" active={p.id === profileId} />
                <div className="min-w-0">
                  <div className="text-sm font-body font-medium text-white truncate">{p.name}</div>
                  <div className="text-xs text-white/55">Lv {p.level}</div>
                </div>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
