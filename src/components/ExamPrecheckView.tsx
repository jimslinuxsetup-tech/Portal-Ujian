import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, CheckSquare } from 'lucide-react';
import type { StudentExamPayload } from '../types';
import { AppNavbar } from './AppNavbar';

interface ExamPrecheckViewProps {
  payload: StudentExamPayload;
  onStartExam: () => Promise<void>;
  onLogout: () => void;
}

const APPLE_EASE = [0.22, 1, 0.36, 1] as const;

export const ExamPrecheckView: React.FC<ExamPrecheckViewProps> = ({
  payload,
  onStartExam,
  onLogout,
}) => {
  const [agreed, setAgreed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { student, exam, attempt } = payload;
  const isResuming = attempt.status === 'SEDANG_UJIAN';

  const handleBegin = async () => {
    if (!agreed && !isResuming) return;
    setError(null);
    setStarting(true);
    try {
      await onStartExam();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai ujian.');
      setStarting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FBFBFD] text-[#0B1320] flex flex-col">
      <AppNavbar
        onBrandClick={onLogout}
        rightSlot={
          <motion.button
            type="button"
            onClick={onLogout}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            transition={{ duration: 0.16, ease: APPLE_EASE }}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] rounded-full transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali</span>
          </motion.button>
        }
      />

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.42, ease: APPLE_EASE }}
          className="max-w-2xl w-full bg-white border border-black/[0.06] rounded-[24px] sm:rounded-[28px] p-5 sm:p-8 space-y-5 sm:space-y-6 shadow-[0_24px_60px_rgba(11,19,32,0.07)]"
        >
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, delay: 0.06, ease: APPLE_EASE }}
            className="pb-5 border-b border-black/[0.06] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-[#0B1320] font-display break-words">
                {exam.subject} — {exam.title}
              </h1>
              <p className="text-xs sm:text-sm text-[#64748B] mt-1 tabular-nums">
                Kelas {exam.gradeLevel} · {exam.questionCount} Soal · {exam.durationMinutes} Menit
                {exam.sessionName ? ` · ${exam.sessionName}` : ''}
                {exam.startTime && exam.endTime ? ` (${exam.startTime}–${exam.endTime})` : ''}
              </p>
            </div>
            <span className="text-xs font-semibold text-[#006BFF] shrink-0">
              {isResuming ? 'Lanjutkan Sesi' : 'Siap Mulai'}
            </span>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.34, delay: 0.12, ease: APPLE_EASE }}
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 p-4 bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl text-sm"
          >
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">Nama</p>
              <p className="font-bold text-[#0B1320] mt-0.5 truncate">{student.nama}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">NISN</p>
              <p className="font-mono font-bold text-[#0B1320] mt-0.5 tabular-nums truncate">
                {student.nisn}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">Kelas</p>
              <p className="font-bold text-[#0B1320] mt-0.5 truncate">{student.kelas}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">Ruang</p>
              <p className="font-bold text-[#0B1320] mt-0.5 truncate">
                {exam.room || student.ruang}
              </p>
            </div>
          </motion.div>

          <motion.ul
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.34, delay: 0.18, ease: APPLE_EASE }}
            className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-2xl space-y-1.5 text-xs sm:text-sm text-[#0B1320] list-disc list-inside"
          >
            <li>Ujian berjalan dalam mode layar penuh (Fullscreen).</li>
            <li>Pindah tab, Alt+Tab, atau keluar layar penuh tercatat otomatis ke pengawas.</li>
            <li>
              Batas pelanggaran maksimal <strong>{exam.maxViolations}×</strong> sebelum ujian terkunci.
            </li>
          </motion.ul>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {!isResuming && (
            <motion.label
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.22, ease: APPLE_EASE }}
              className="flex items-center gap-3 p-3.5 border border-[#E5EAF0] bg-[#F8FAFC] hover:bg-[#F1F5F9]/70 rounded-2xl cursor-pointer text-sm text-[#0B1320] transition-colors"
            >
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-[#006BFF]"
              />
              <span>Data benar dan saya siap mengerjakan ujian dengan jujur.</span>
            </motion.label>
          )}

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.34, delay: 0.26, ease: APPLE_EASE }}
            className="flex justify-end"
          >
            <motion.button
              type="button"
              onClick={handleBegin}
              disabled={starting || (!agreed && !isResuming)}
              whileHover={{ scale: starting || (!agreed && !isResuming) ? 1 : 1.015 }}
              whileTap={{ scale: starting || (!agreed && !isResuming) ? 1 : 0.98 }}
              transition={{ duration: 0.16, ease: APPLE_EASE }}
              className="w-full sm:w-auto px-6 py-3 text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] disabled:bg-slate-300 disabled:cursor-not-allowed rounded-full transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_24px_rgba(11,19,32,0.14)]"
            >
              <CheckSquare className="w-4 h-4" />
              <span>
                {starting
                  ? 'Menyiapkan...'
                  : isResuming
                  ? 'Lanjutkan Ujian'
                  : 'Mulai Ujian'}
              </span>
            </motion.button>
          </motion.div>
        </motion.div>
      </main>
    </div>
  );
};
