import { ReactNode } from 'react';
import { motion } from 'framer-motion';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <motion.div
      className="flex flex-col items-center justify-center py-20 text-center px-6"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
    >
      <div className="w-16 h-16 rounded-2xl badge-sing flex items-center justify-center mb-4 text-ink">{icon}</div>
      <h3 className="font-display font-semibold text-xl text-white mb-2">{title}</h3>
      {description && <p className="text-white/60 font-body text-sm max-w-xs mb-6">{description}</p>}
      {action}
    </motion.div>
  );
}
