import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

export const APPLE_EASE = [0.22, 1, 0.36, 1] as const;

interface SmoothModalProps {
  open: boolean;
  onClose?: () => void;
  maxWidthClass?: string;
  overlayClassName?: string;
  panelClassName?: string;
  children: React.ReactNode;
}

export const SmoothModal: React.FC<SmoothModalProps> = ({
  open,
  onClose,
  maxWidthClass = 'max-w-lg',
  overlayClassName = 'bg-[#0B1320]/45 backdrop-blur-sm',
  panelClassName = 'bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 shadow-[0_24px_60px_rgba(11,19,32,0.18)] max-h-[90vh] overflow-y-auto',
  children,
}) => {
  useEffect(() => {
    if (!open || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: APPLE_EASE }}
          onClick={onClose}
          className={`fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 ${overlayClassName}`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.26, ease: APPLE_EASE }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface SmoothBannerProps {
  show: boolean;
  variant?: 'success' | 'error' | 'warning' | 'info';
  onDismiss?: () => void;
  className?: string;
  children: React.ReactNode;
}

const BANNER_TONES: Record<NonNullable<SmoothBannerProps['variant']>, string> = {
  success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  error: 'bg-red-50 border-red-200 text-red-900',
  warning: 'bg-amber-50 border-amber-200 text-amber-900',
  info: 'bg-[#EEF4FF] border-[#006BFF]/20 text-[#0B1320]',
};

export const SmoothBanner: React.FC<SmoothBannerProps> = ({
  show,
  variant = 'success',
  onDismiss,
  className = '',
  children,
}) => {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -8, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.985 }}
          transition={{ duration: 0.22, ease: APPLE_EASE }}
          className={`p-3.5 rounded-2xl border text-sm flex items-center justify-between gap-3 ${BANNER_TONES[variant]} ${className}`}
        >
          <div className="min-w-0 flex-1">{children}</div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup notifikasi"
              className="opacity-70 hover:opacity-100 cursor-pointer shrink-0 transition-opacity"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
