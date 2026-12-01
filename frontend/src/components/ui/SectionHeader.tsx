import { ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, X, Loader2 } from 'lucide-react';
import { create } from 'zustand';

// ─── SectionHeader ────────────────────────────────────────────────────────────
interface SectionHeaderProps {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  count?: number;
}

export function SectionHeader({ title, icon, action, count }: SectionHeaderProps) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        {icon && <span className="text-brand-400">{icon}</span>}
        <h2 className="font-display font-semibold text-base text-white">{title}</h2>
        {count !== undefined && (
          <span className="text-xs font-mono text-white/55 bg-white/5 px-1.5 py-0.5 rounded-md">{count}</span>
        )}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

// ─── SongStatusBadge ──────────────────────────────────────────────────────────
interface SongStatusBadgeProps {
  status: string;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
  pending: { label: 'En espera', color: 'text-amber-300', bg: 'bg-amber-500/10', border: 'border-amber-500/20' },
  processing: { label: 'Procesando', color: 'text-blue-300', bg: 'bg-blue-500/10', border: 'border-blue-500/20' },
  ready: { label: 'Lista', color: 'text-green-300', bg: 'bg-green-500/10', border: 'border-green-500/20' },
  error: { label: 'Error', color: 'text-red-300', bg: 'bg-red-500/10', border: 'border-red-500/20' },
  archived: { label: 'Archivada', color: 'text-white/60', bg: 'bg-white/5', border: 'border-white/10' },
};

export function SongStatusBadge({ status }: SongStatusBadgeProps) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.pending;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-body border ${config.color} ${config.bg} ${config.border}`}
    >
      {status === 'processing' && <Loader2 size={10} className="animate-spin" />}
      {config.label}
    </span>
  );
}

// ─── Toast system ─────────────────────────────────────────────────────────────
interface Toast {
  id: string;
  type: 'success' | 'error' | 'info' | 'loading';
  message: string;
  duration?: number;
}

interface ToastStore {
  toasts: Toast[];
  add: (toast: Omit<Toast, 'id'>) => string;
  remove: (id: string) => void;
  success: (message: string, duration?: number) => void;
  error: (message: string, duration?: number) => void;
  info: (message: string, duration?: number) => void;
  loading: (message: string) => string;
}

export const useToast = create<ToastStore>((set, get) => ({
  toasts: [],

  add: (toast) => {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
    if (toast.type !== 'loading' && toast.duration !== 0) {
      setTimeout(() => get().remove(id), toast.duration || 4000);
    }
    return id;
  },

  remove: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  success: (message, duration) => {
    get().add({ type: 'success', message, duration });
  },
  error: (message, duration) => {
    get().add({ type: 'error', message, duration });
  },
  info: (message, duration) => {
    get().add({ type: 'info', message, duration });
  },
  loading: (message) => get().add({ type: 'loading', message, duration: 0 }),
}));

const TOAST_ICONS = {
  success: <CheckCircle2 size={15} className="text-green-400 flex-shrink-0" />,
  error: <AlertCircle size={15} className="text-red-400 flex-shrink-0" />,
  info: <Info size={15} className="text-blue-400 flex-shrink-0" />,
  loading: <Loader2 size={15} className="text-brand-400 flex-shrink-0 animate-spin" />,
};

export function Toaster() {
  const { toasts, remove } = useToast();

  return (
    <div className="fixed bottom-28 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            className="flex items-center gap-3 px-4 py-3 rounded-xl panel-raised shadow-lg pointer-events-auto max-w-xs"
            initial={{ opacity: 0, x: 40, scale: 0.9 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.9 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          >
            {TOAST_ICONS[toast.type]}
            <span className="text-sm font-body text-white flex-1">{toast.message}</span>
            <button
              onClick={() => remove(toast.id)}
              className="text-white/55 hover:text-white/60 transition-colors flex-shrink-0"
            >
              <X size={13} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
