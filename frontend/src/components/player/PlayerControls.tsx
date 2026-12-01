import { motion } from 'framer-motion';
import { Play, Pause, Volume2, VolumeX, Mic2, MicOff, ArrowLeft } from 'lucide-react';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { formatDuration } from '@/utils/format';

interface PlayerControlsProps {
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  vocalsMuted: boolean;
  micEnabled: boolean;
  onPlayPause: () => void;
  onSeek: (ratio: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onToggleVocals: () => void;
  onToggleMic: () => void;
  onBack: () => void;
}

export function PlayerControls({
  playing,
  position,
  duration,
  volume,
  muted,
  vocalsMuted,
  micEnabled,
  onPlayPause,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleVocals,
  onToggleMic,
  onBack,
}: PlayerControlsProps) {
  return (
    <div className="glass-strong rounded-2xl px-5 py-4 space-y-3">
      {/* Progress */}
      <div className="space-y-1">
        <ProgressBar
          value={duration > 0 ? position / duration : 0}
          height={5}
          onClick={(ratio) => onSeek(ratio * duration)}
          animated
        />
        <div className="flex justify-between text-xs font-mono text-white/30">
          <span>{formatDuration(position)}</span>
          <span>{formatDuration(duration)}</span>
        </div>
      </div>

      {/* Controls row */}
      {/* 3 columns, equal sides: play stays at the true center */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        {/* Back */}
        <div>
          <button onClick={onBack} className="text-white/40 hover:text-white transition-colors p-1">
            <ArrowLeft size={18} />
          </button>
        </div>

        {/* Play/Pause */}
        <div className="flex justify-center">
          <motion.button
            onClick={onPlayPause}
            className="w-14 h-14 rounded-full gradient-brand flex items-center justify-center neon-glow-purple"
            whileTap={{ scale: 0.9 }}
          >
            {playing ? <Pause size={22} className="text-white" /> : <Play size={22} className="text-white ml-1" />}
          </motion.button>
        </div>

        {/* Right cluster */}
        <div className="flex items-center justify-end gap-2">
          {/* Mic */}
          <button
            onClick={onToggleMic}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-body transition-all ${
              micEnabled
                ? 'bg-brand-500/25 text-brand-300 border border-brand-500/40'
                : 'glass text-white/40 hover:text-white/70'
            }`}
          >
            {micEnabled ? <Mic2 size={13} /> : <MicOff size={13} />}
            {micEnabled ? 'Micrófono activo' : 'Micrófono'}
          </button>

          {/* Guide vocals */}
          <button
            onClick={onToggleVocals}
            className={`px-3 py-1.5 rounded-xl text-xs font-body transition-all glass ${
              vocalsMuted ? 'text-white/25' : 'text-green-400 border-green-500/30'
            }`}
          >
            Voz guía
          </button>

          {/* Volume */}
          <button onClick={onToggleMute} className="text-white/40 hover:text-white transition-colors">
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={volume}
            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
            className="w-20 accent-brand-500"
          />
        </div>
      </div>
    </div>
  );
}
