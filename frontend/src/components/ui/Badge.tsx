import { ReactNode } from 'react';
import { clsx } from 'clsx';

interface BadgeProps {
  children: ReactNode;
  color?: string;
  className?: string;
}

export function Badge({ children, color, className }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-body font-medium',
        !color && 'bg-white/10 text-white/60',
        className,
      )}
      style={color ? { background: `${color}20`, color, border: `1px solid ${color}40` } : undefined}
    >
      {children}
    </span>
  );
}
