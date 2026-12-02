import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

export const ExamHeroVector: React.FC = () => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="relative rounded-3xl bg-[#F8FAFC] border border-[#E5EAF0] overflow-hidden select-none p-5 sm:p-7">
      <svg
        viewBox="0 0 640 340"
        className="w-full h-auto block"
        role="img"
        aria-label="Pratinjau ruang ujian terintegrasi data siswa, soal pilihan ganda dan esai, serta perisai anti-pindah tab"
      >
        {/* Subtle Calendly-inspired soft geometric background arcs */}
        <circle cx="575" cy="52" r="88" fill="#EBF3FF" />
        <circle cx="62" cy="296" r="76" fill="#EEF2FF" />

        {/* Main Product UI Mockup Card (Calendly style two-pane scheduling/exam card) */}
        <rect
          x="36"
          y="24"
          width="568"
          height="286"
          rx="20"
          fill="#FFFFFF"
          stroke="#E5EAF0"
          strokeWidth="2"
        />

        {/* Left Pane inside Mockup: Student Identity & Exam Info */}
        <line x1="232" y1="24" x2="232" y2="310" stroke="#E5EAF0" strokeWidth="1.5" />

        {/* Small brand ring */}
        <circle cx="72" cy="64" r="14" fill="#006BFF" />
        <circle cx="72" cy="64" r="6" fill="#FFFFFF" />
        <rect x="96" y="55" width="94" height="8" rx="4" fill="#0B3558" />
        <rect x="96" y="69" width="66" height="5" rx="2.5" fill="#94A3B8" />

        <rect x="58" y="102" width="128" height="10" rx="5" fill="#0B3558" />
        <rect x="58" y="120" width="98" height="6" rx="3" fill="#64748B" />

        {/* Meta lines (Duration, Guard, NISN) */}
        <circle cx="64" cy="156" r="5" fill="#006BFF" />
        <rect x="78" y="153" width="96" height="6" rx="3" fill="#476788" />

        <circle cx="64" cy="180" r="5" fill="#10B981" />
        <rect x="78" y="177" width="112" height="6" rx="3" fill="#476788" />

        <circle cx="64" cy="204" r="5" fill="#F59E0B" />
        <rect x="78" y="201" width="84" height="6" rx="3" fill="#476788" />

        {/* Verified NISN box */}
        <rect x="58" y="236" width="150" height="48" rx="12" fill="#F8FAFC" stroke="#E5EAF0" strokeWidth="1.5" />
        <text
          x="72"
          y="256"
          fill="#0B3558"
          fontSize="10"
          fontWeight="700"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          NISN Terverifikasi
        </text>
        <text
          x="72"
          y="273"
          fill="#006BFF"
          fontSize="10.5"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          0094812001 · IX A
        </text>

        {/* Right Pane inside Mockup: Question + Interactive Slots (Calendly slot-picker look) */}
        <text
          x="262"
          y="64"
          fill="#0B3558"
          fontSize="13"
          fontWeight="700"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Soal 1 dari 25 · Pilihan Ganda
        </text>
        <rect x="498" y="48" width="76" height="24" rx="8" fill="#0B3558" />
        <text
          x="516"
          y="64"
          fill="#FFFFFF"
          fontSize="10.5"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          44:59
        </text>

        <rect x="262" y="88" width="290" height="8" rx="4" fill="#1E293B" />
        <rect x="262" y="104" width="210" height="7" rx="3.5" fill="#64748B" />

        {/* Answer Option Cards (Calendly time-slot button style) */}
        <rect x="262" y="130" width="312" height="32" rx="10" fill="#FFFFFF" stroke="#E5EAF0" strokeWidth="1.5" />
        <text x="280" y="150" fill="#476788" fontSize="10.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
          A. 66 cm²
        </text>

        <motion.g
          animate={prefersReducedMotion ? undefined : { scale: [1, 1.015, 1] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
          style={{ originX: '418px', originY: '188px' }}
        >
          <rect x="262" y="172" width="312" height="34" rx="10" fill="#EBF3FF" stroke="#006BFF" strokeWidth="2" />
          <text x="280" y="193" fill="#006BFF" fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
            B. 153 cm²
          </text>
          <rect x="488" y="180" width="72" height="18" rx="6" fill="#006BFF" />
          <text x="502" y="192" fill="#FFFFFF" fontSize="9" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">
            Terpilih
          </text>
        </motion.g>

        <rect x="262" y="216" width="312" height="32" rx="10" fill="#FFFFFF" stroke="#E5EAF0" strokeWidth="1.5" />
        <text x="280" y="236" fill="#476788" fontSize="10.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
          C. 160 cm²
        </text>

        <rect x="262" y="258" width="312" height="32" rx="10" fill="#FFFFFF" stroke="#E5EAF0" strokeWidth="1.5" />
        <text x="280" y="278" fill="#476788" fontSize="10.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
          D. 180 cm²
        </text>

        {/* Floating Anti-Tab Guard Card bottom-right */}
        <motion.g
          animate={prefersReducedMotion ? undefined : { y: [-3, 3, -3] }}
          transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
        >
          <rect
            x="412"
            y="256"
            width="206"
            height="58"
            rx="14"
            fill="#0B3558"
          />
          <circle cx="440" cy="285" r="14" fill="#10B981" />
          <path
            d="M434 285 L438.5 289.5 L447 281"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x="464"
            y="281"
            fill="#FFFFFF"
            fontSize="10"
            fontWeight="700"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            Mode Layar Penuh
          </text>
          <text
            x="464"
            y="296"
            fill="#93C5FD"
            fontSize="9"
            fontWeight="500"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            Anti-Pindah Tab Aktif
          </text>
        </motion.g>
      </svg>
    </div>
  );
};
