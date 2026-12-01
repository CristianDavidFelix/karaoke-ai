import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import type { Profile } from '@/types';

interface ProfileAvatarProps {
  profile: Profile;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  active?: boolean;
  onClick?: () => void;
  showName?: boolean;
}

const SIZES = {
  sm: { container: 'w-8 h-8', text: 'text-sm', name: 'text-xs' },
  md: { container: 'w-12 h-12', text: 'text-base', name: 'text-xs' },
  lg: { container: 'w-16 h-16', text: 'text-xl', name: 'text-sm' },
  xl: { container: 'w-24 h-24', text: 'text-3xl', name: 'text-sm' },
};

export function ProfileAvatar({ profile, size = 'md', active = false, onClick, showName = false }: ProfileAvatarProps) {
  const s = SIZES[size];

  return (
    <motion.div
      className="flex flex-col items-center gap-1.5 cursor-pointer"
      onClick={onClick}
      whileTap={{ scale: 0.94 }}
    >
      <div className="relative">
        <div
          className={`${s.container} rounded-xl flex items-center justify-center font-display font-black text-white select-none`}
          style={{
            backgroundColor: profile.color,
            boxShadow: active ? `0 0 0 2px white, 0 0 0 4px ${profile.color}` : undefined,
          }}
        >
          {profile.avatar_url ? (
            <img src={profile.avatar_url} alt={profile.name} className="w-full h-full object-cover rounded-xl" />
          ) : (
            <span className={s.text}>{profile.name[0].toUpperCase()}</span>
          )}
        </div>

        {active && (
          <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-green-400 flex items-center justify-center">
            <Check size={9} className="text-white" />
          </div>
        )}
      </div>

      {showName && (
        <span className={`${s.name} font-body font-medium text-white/70 max-w-[80px] truncate text-center`}>
          {profile.name}
        </span>
      )}
    </motion.div>
  );
}
