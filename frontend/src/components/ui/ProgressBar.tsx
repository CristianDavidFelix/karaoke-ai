import { motion } from 'framer-motion';

interface ProgressBarProps {
  value: number; // 0–1
  height?: number;
  color?: string;
  bg?: string;
  animated?: boolean;
  className?: string;
  onClick?: (ratio: number) => void;
}

export function ProgressBar({
  value,
  height = 4,
  color = 'linear-gradient(90deg, #5050ff, #ff3d9a)',
  bg = 'rgba(255,255,255,0.08)',
  animated = true,
  className = '',
  onClick,
}: ProgressBarProps) {
  const pct = Math.max(0, Math.min(1, value)) * 100;

  function handleClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!onClick) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    onClick(Math.max(0, Math.min(1, ratio)));
  }

  return (
    <div
      className={`relative rounded-full overflow-hidden ${onClick ? 'cursor-pointer' : ''} ${className}`}
      style={{ height, background: bg }}
      onClick={handleClick}
    >
      <motion.div
        className="absolute inset-y-0 left-0 rounded-full"
        style={{ background: color }}
        animate={{ width: `${pct}%` }}
        transition={animated ? { duration: 0.15 } : { duration: 0 }}
      />
    </div>
  );
}
