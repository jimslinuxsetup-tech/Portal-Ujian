import React from 'react';
import { motion } from 'motion/react';

interface AppNavbarProps {
  onBrandClick?: () => void;
  brandHref?: string;
  centerSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  mobileSubBar?: React.ReactNode;
  mobileSubBarClassName?: string;
}

const APPLE_EASE = [0.22, 1, 0.36, 1] as const;

export const AppNavbar: React.FC<AppNavbarProps> = ({
  onBrandClick,
  brandHref,
  centerSlot,
  rightSlot,
  mobileSubBar,
  mobileSubBarClassName = 'md:hidden',
}) => {
  const brandInner = (
    <>
      <img
        src="/assets/aistudio/SMP_Logo__Tanpa_Kompres__a32fc1aa.png"
        alt="Logo SMP Modern NU Plemahan Kediri"
        className="w-7 h-7 sm:w-8 sm:h-8 object-contain shrink-0"
      />
      <span className="text-sm sm:text-base font-bold tracking-tight text-[#0B1320] font-display whitespace-nowrap truncate">
        SMP Modern NU Plemahan
      </span>
    </>
  );

  return (
    <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-xl border-b border-black/[0.06] w-full">
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: APPLE_EASE }}
        className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-6"
      >
        {brandHref ? (
          <a
            href={brandHref}
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink"
          >
            {brandInner}
          </a>
        ) : onBrandClick ? (
          <button
            type="button"
            onClick={onBrandClick}
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink cursor-pointer text-left"
          >
            {brandInner}
          </button>
        ) : (
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink">
            {brandInner}
          </div>
        )}

        {centerSlot && <div className="min-w-0 flex justify-center">{centerSlot}</div>}

        {rightSlot && (
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">{rightSlot}</div>
        )}
      </motion.div>

      {mobileSubBar && (
        <div
          className={`${mobileSubBarClassName} border-t border-black/[0.05] bg-white/75 px-3 sm:px-6 py-1.5`}
        >
          <div className="max-w-7xl mx-auto">{mobileSubBar}</div>
        </div>
      )}
    </header>
  );
};
