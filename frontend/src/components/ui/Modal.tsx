import { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  maxWidth?: string;
}

/**
 * Rendered into <body> through a portal. Inside a card that animates
 * (transform) or clips (overflow-hidden), `position: fixed` is measured
 * against that card instead of the window, so the dialog came out cut off
 * inside it, as the phone-remote QR did in Settings.
 */
export function Modal({ open, onClose, title, children, maxWidth = 'max-w-md' }: ModalProps) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          {/* Panel */}
          <motion.div
            className={`fixed inset-0 z-50 flex items-center justify-center p-4`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className={`glass-strong rounded-2xl w-full ${maxWidth} shadow-2xl max-h-[90vh] flex flex-col`}
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            >
              {title && (
                <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-white/5">
                  <h2 className="font-display font-semibold text-white">{title}</h2>
                  <button onClick={onClose} className="text-white/30 hover:text-white/70 transition-colors p-1">
                    <X size={16} />
                  </button>
                </div>
              )}
              <div className="p-5 overflow-y-auto no-scrollbar">{children}</div>
            </motion.div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
