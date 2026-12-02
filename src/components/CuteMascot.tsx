import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface CuteMascotProps {
  mood?: 'study' | 'cheer' | 'guard' | 'celebrate';
  size?: number;
  className?: string;
}

export const CuteMascot: React.FC<CuteMascotProps> = ({
  mood = 'study',
  size = 64,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      className={className}
      aria-hidden="true"
      animate={
        prefersReducedMotion
          ? undefined
          : mood === 'celebrate'
          ? { y: [0, -4, 0], rotate: [-2, 2, -2] }
          : { y: [0, -2.5, 0] }
      }
      transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
    >
      {/* Clean Calendly ice-blue circle backdrop */}
      <circle cx="48" cy="50" r="40" fill="#EBF3FF" />

      {/* Ears */}
      <path d="M24 28 L34 22 L38 34 Z" fill="#006BFF" />
      <path d="M72 28 L62 22 L58 34 Z" fill="#006BFF" />

      {/* Body */}
      <ellipse cx="48" cy="56" rx="26" ry="26" fill="#006BFF" />
      {/* Belly */}
      <ellipse cx="48" cy="64" rx="16" ry="15" fill="#F8FAFC" />

      {/* SMP Navy Tie */}
      <path d="M45 54 L51 54 L50 67 L48 70 L46 67 Z" fill="#0B3558" />
      <circle cx="48" cy="54" r="3" fill="#F59E0B" />

      {/* Soft Cheeks */}
      <ellipse cx="30" cy="49" rx="4" ry="2.5" fill="#FDA4AF" opacity="0.85" />
      <ellipse cx="66" cy="49" rx="4" ry="2.5" fill="#FDA4AF" opacity="0.85" />

      {/* Round Glasses */}
      <circle cx="38" cy="43" r="8.5" fill="#FFFFFF" stroke="#0B3558" strokeWidth="2.5" />
      <circle cx="58" cy="43" r="8.5" fill="#FFFFFF" stroke="#0B3558" strokeWidth="2.5" />
      <line x1="46.5" y1="43" x2="49.5" y2="43" stroke="#0B3558" strokeWidth="2.5" />

      {/* Eyes */}
      {mood === 'celebrate' ? (
        <>
          <path d="M35 43 Q38 39 41 43" stroke="#0B3558" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          <path d="M55 43 Q58 39 61 43" stroke="#0B3558" strokeWidth="2.4" strokeLinecap="round" fill="none" />
        </>
      ) : (
        <>
          <circle cx="38" cy="43" r="3.4" fill="#0B3558" />
          <circle cx="58" cy="43" r="3.4" fill="#0B3558" />
          <circle cx="39.2" cy="41.8" r="1.2" fill="#FFFFFF" />
          <circle cx="59.2" cy="41.8" r="1.2" fill="#FFFFFF" />
        </>
      )}

      {/* Beak */}
      <path d="M45 48 L51 48 L48 52.5 Z" fill="#F59E0B" />

      {/* Shield Accent */}
      {mood === 'guard' && (
        <g transform="translate(64, 54)">
          <path
            d="M12 2 L22 6 V14 C22 20 17 24 12 26 C7 24 2 20 2 14 V6 Z"
            fill="#10B981"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          <path d="M8 14 L11 17 L16 11" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {mood === 'celebrate' && (
        <g>
          <path d="M16 20 L18 15 L20 20 L25 22 L20 24 L18 29 L16 24 L11 22 Z" fill="#F59E0B" />
          <path d="M76 18 L77.5 14 L79 18 L83 19.5 L79 21 L77.5 25 L76 21 L72 19.5 Z" fill="#10B981" />
        </g>
      )}

      {/* Waving Wing */}
      <motion.ellipse
        cx="21"
        cy="56"
        rx="6"
        ry="11"
        fill="#0052CC"
        transform="rotate(20 21 56)"
        animate={
          prefersReducedMotion ? undefined : { rotate: [20, 32, 20] }
        }
        transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
      />
      <ellipse
        cx="75"
        cy="58"
        rx="6"
        ry="11"
        fill="#0052CC"
        transform="rotate(-16 75 58)"
      />
    </motion.svg>
  );
};
