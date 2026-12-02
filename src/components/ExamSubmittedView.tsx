import React from 'react';
import { motion } from 'motion/react';
import { Home } from 'lucide-react';
import type { ExamAttempt, ExamPublic, StudentPublic } from '../types';
import { AppNavbar } from './AppNavbar';

interface ExamSubmittedViewProps {
  student: StudentPublic;
  exam: ExamPublic;
  attempt: ExamAttempt;
  onBackToLogin: () => void;
}

const APPLE_EASE = [0.22, 1, 0.36, 1] as const;

export const ExamSubmittedView: React.FC<ExamSubmittedViewProps> = ({
  student,
  exam,
  attempt,
  onBackToLogin,
}) => {
  const answeredCount = Object.values(attempt.answers).filter((val) =>
    typeof val === 'string' ? val.trim().length > 0 : typeof val === 'number'
  ).length;

  const submittedTime = attempt.submittedAt
    ? new Date(attempt.submittedAt).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '-';

  const isPendingEssay = attempt.gradingStatus === 'MENUNGGU_KOREKSI';

  return (
    <div className="min-h-screen bg-[#FBFBFD] text-[#0B1320] flex flex-col">
      <AppNavbar
        onBrandClick={onBackToLogin}
        rightSlot={
          <>
            <span className="hidden sm:inline text-xs font-semibold text-emerald-700 mr-1">
              Selesai
            </span>
            <motion.button
              type="button"
              onClick={onBackToLogin}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              transition={{ duration: 0.16, ease: APPLE_EASE }}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] rounded-full transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Portal Siswa</span>
            </motion.button>
          </>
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
            className="pb-5 border-b border-black/[0.06]"
          >
            <p className="text-xs font-semibold text-emerald-700">
              Jawaban Tersimpan
            </p>
            <h1 className="text-lg sm:text-xl font-bold text-[#0B1320] font-display mt-0.5 break-words">
              {exam.subject} — {exam.title}
            </h1>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.34, delay: 0.12, ease: APPLE_EASE }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm p-4 bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl"
          >
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">Nama</p>
              <p className="font-bold text-[#0B1320] mt-0.5 truncate">{student.nama}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">NISN / Kelas</p>
              <p className="font-bold text-[#0B1320] mt-0.5 tabular-nums truncate">
                <span className="font-mono">{student.nisn}</span> · {student.kelas}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">Waktu Kumpul</p>
              <p className="font-bold text-[#0B1320] mt-0.5 tabular-nums">
                {submittedTime}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">Terjawab</p>
              <p className="font-bold text-[#0B1320] mt-0.5 tabular-nums">
                {answeredCount}/{attempt.totalQuestions} soal
              </p>
            </div>
          </motion.div>

          {attempt.score !== null ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.38, delay: 0.18, ease: APPLE_EASE }}
              className="p-5 bg-[#EEF4FF] border border-[#006BFF]/15 rounded-2xl flex items-center justify-between gap-4"
            >
              <div>
                <p className="text-xs font-bold text-[#006BFF]">
                  {isPendingEssay ? 'Nilai Sementara (Esai Menunggu Koreksi)' : 'Nilai Akhir'}
                </p>
                {!isPendingEssay && (
                  <p className="text-xs text-[#0B1320] mt-0.5 tabular-nums">
                    PG Benar: {attempt.correctCount}
                  </p>
                )}
              </div>
              <p className="text-3xl font-extrabold font-mono tabular-nums text-[#0B1320]">
                {attempt.score}
              </p>
            </motion.div>
          ) : (
            <motion.p
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.18, ease: APPLE_EASE }}
              className="text-xs text-[#64748B] p-3.5 bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl"
            >
              Nilai akan diumumkan oleh guru.
            </motion.p>
          )}

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.34, delay: 0.24, ease: APPLE_EASE }}
            className="flex justify-end"
          >
            <motion.button
              type="button"
              onClick={onBackToLogin}
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.16, ease: APPLE_EASE }}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] rounded-full transition-colors flex items-center gap-2 cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>Kembali</span>
            </motion.button>
          </motion.div>
        </motion.div>
      </main>
    </div>
  );
};
