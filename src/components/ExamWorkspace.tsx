import React, { useCallback, useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, Timestamp } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertOctagon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  Maximize2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
  ZoomIn,
} from 'lucide-react';
import { db } from '../firebase';
import { useExamLockdown } from '../hooks/useExamLockdown';
import {
  fetchStudentLatestAttempt,
  reportStudentAttemptViolation,
  saveStudentAttemptAnswer,
  submitAndGradeAttempt,
} from '../services/examFirestore';
import type { ExamAttempt, QuestionPublic, StudentExamPayload, ViolationType } from '../types';
import { AppNavbar } from './AppNavbar';

const APPLE_EASE = [0.22, 1, 0.36, 1] as const;

interface ExamWorkspaceProps {
  uid: string;
  initialPayload: StudentExamPayload;
  onSubmitted: (updatedAttempt: ExamAttempt) => void;
  onExit: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function isQuestionAnswered(
  q: QuestionPublic,
  answers: Record<string, number | string>
): boolean {
  const val = answers[q.id];
  if (q.type === 'ESAI') {
    return typeof val === 'string' && val.trim().length > 0;
  }
  return typeof val === 'number';
}

function tsToIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    const fn = (val as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') return fn().toISOString();
  }
  return null;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export const ExamWorkspace: React.FC<ExamWorkspaceProps> = ({
  uid,
  initialPayload,
  onSubmitted,
  onExit,
}) => {
  const [payload, setPayload] = useState<StudentExamPayload>(initialPayload);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(initialPayload.remainingSeconds);
  const [fontScale, setFontScale] = useState<'normal' | 'large'>('normal');
  const [savingStatus, setSavingStatus] = useState<'idle' | 'saving' | 'saved'>('saved');
  const [showConfirmSubmit, setShowConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingUnlock, setCheckingUnlock] = useState(false);
  const [zoomImageSrc, setZoomImageSrc] = useState<string | null>(null);

  const payloadRef = useRef<StudentExamPayload>(initialPayload);
  const essaySaveTimerRef = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const violationLockRef = useRef(false);

  useEffect(() => {
    payloadRef.current = payload;
  }, [payload]);

  const { student, exam, questions, attempt } = payload;
  const isLocked = attempt.status === 'TERKUNCI';
  const isOngoing = attempt.status === 'SEDANG_UJIAN';

  const executeFinalSubmit = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);

    if (essaySaveTimerRef.current) {
      window.clearTimeout(essaySaveTimerRef.current);
      essaySaveTimerRef.current = null;
    }

    const latest = payloadRef.current;
    try {
      if (latest.attempt.status === 'SEDANG_UJIAN') {
        await saveStudentAttemptAnswer(
          uid,
          latest.exam.id,
          latest.attempt.answers,
          latest.attempt.flagged
        );
      }
      const finalized = await submitAndGradeAttempt(
        uid,
        latest.exam,
        latest.attempt.answers
      );
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      onSubmitted(finalized);
    } catch {
      submittingRef.current = false;
      setSubmitting(false);
      setShowConfirmSubmit(false);
      const fresh = await fetchStudentLatestAttempt(uid, latest.exam).catch(() => null);
      if (fresh) {
        setPayload((prev) => ({ ...prev, attempt: fresh.attempt }));
      }
    }
  }, [onSubmitted, uid]);

  const handleViolationReport = useCallback(
    async (type: ViolationType, detail: string) => {
      const currentAttempt = payloadRef.current.attempt;
      if (currentAttempt.status !== 'SEDANG_UJIAN' || violationLockRef.current) return;
      violationLockRef.current = true;
      try {
        const updated = await reportStudentAttemptViolation(
          uid,
          payloadRef.current.exam.id,
          currentAttempt,
          type,
          detail
        );
        setPayload((prev) => ({
          ...prev,
          attempt: updated,
        }));
      } catch {
        // Ignore transient network errors
      } finally {
        violationLockRef.current = false;
      }
    },
    [uid]
  );

  const {
    isFullscreen,
    fullscreenSupported,
    warning,
    shortcutToast,
    enterFullscreen,
    dismissWarning,
  } = useExamLockdown({
    enabled: isOngoing,
    onViolation: handleViolationReport,
  });

  useEffect(() => {
    if (isOngoing) {
      enterFullscreen().catch(() => {});
    }
  }, [enterFullscreen, isOngoing]);

  useEffect(() => {
    if (!isOngoing) return;
    if (remainingSeconds <= 0) {
      executeFinalSubmit();
      return;
    }
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          executeFinalSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [executeFinalSubmit, isOngoing, remainingSeconds]);

  useEffect(() => {
    const attemptId = `${uid}_${exam.id}`;
    const unsub = onSnapshot(doc(db, 'attempts', attemptId), async (snap) => {
      if (!snap.exists()) {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        onExit();
        return;
      }

      const data = snap.data();
      const remoteStatus = data.status as ExamAttempt['status'];

      if (remoteStatus === 'SELESAI' && !submittingRef.current) {
        const fresh = await fetchStudentLatestAttempt(uid, exam).catch(() => null);
        if (fresh) {
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          onSubmitted(fresh.attempt);
        }
        return;
      }

      setPayload((prev) => {
        const wasLocked = prev.attempt.status === 'TERKUNCI';
        const nextAttempt: ExamAttempt = {
          ...prev.attempt,
          status: remoteStatus,
          tabViolations: Number(data.tabViolations ?? prev.attempt.tabViolations),
          maxViolations: Number(data.maxViolations ?? prev.attempt.maxViolations),
          violationLogs: Array.isArray(data.violationLogs)
            ? (data.violationLogs as ExamAttempt['violationLogs'])
            : prev.attempt.violationLogs,
          startedAt: tsToIso(data.startedAt) ?? prev.attempt.startedAt,
        };
        if (wasLocked && remoteStatus === 'SEDANG_UJIAN') {
          enterFullscreen().catch(() => {});
        }
        return { ...prev, attempt: nextAttempt };
      });
    });

    return () => unsub();
  }, [enterFullscreen, exam, onExit, onSubmitted, uid]);

  useEffect(() => {
    return () => {
      if (essaySaveTimerRef.current) {
        window.clearTimeout(essaySaveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!zoomImageSrc) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setZoomImageSrc(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomImageSrc]);

  const currentQuestion = questions[currentIndex];

  const handleSelectOption = async (optionIndex: number) => {
    if (!currentQuestion || isLocked || !isOngoing) return;
    const nextAnswers = {
      ...payloadRef.current.attempt.answers,
      [currentQuestion.id]: optionIndex,
    };
    const nextFlagged = payloadRef.current.attempt.flagged;

    setSavingStatus('saving');
    setPayload((prev) => ({
      ...prev,
      attempt: {
        ...prev.attempt,
        answers: nextAnswers,
      },
    }));

    try {
      await saveStudentAttemptAnswer(uid, exam.id, nextAnswers, nextFlagged);
      setSavingStatus('saved');
    } catch {
      const fresh = await fetchStudentLatestAttempt(uid, exam).catch(() => null);
      if (fresh) setPayload((prev) => ({ ...prev, attempt: fresh.attempt }));
    }
  };

  const flushEssaySave = useCallback(
    async (questionId: string, text: string) => {
      if (payloadRef.current.attempt.status !== 'SEDANG_UJIAN') return;
      setSavingStatus('saving');
      const nextAnswers = { ...payloadRef.current.attempt.answers };
      if (text.trim().length > 0) {
        nextAnswers[questionId] = text.slice(0, 5000);
      } else {
        delete nextAnswers[questionId];
      }
      try {
        await saveStudentAttemptAnswer(
          uid,
          payloadRef.current.exam.id,
          nextAnswers,
          payloadRef.current.attempt.flagged
        );
        setSavingStatus('saved');
      } catch {
        // ignore transient save error
      }
    },
    [uid]
  );

  const handleEssayChange = (text: string) => {
    if (!currentQuestion || isLocked || !isOngoing) return;
    const qId = currentQuestion.id;
    const clipped = text.slice(0, 5000);
    setSavingStatus('saving');
    setPayload((prev) => ({
      ...prev,
      attempt: {
        ...prev.attempt,
        answers: {
          ...prev.attempt.answers,
          [qId]: clipped,
        },
      },
    }));

    if (essaySaveTimerRef.current) {
      window.clearTimeout(essaySaveTimerRef.current);
    }
    essaySaveTimerRef.current = window.setTimeout(() => {
      flushEssaySave(qId, clipped);
    }, 1500);
  };

  const handleToggleFlag = async () => {
    if (!currentQuestion || isLocked || !isOngoing) return;
    const currentlyFlagged = attempt.flagged.includes(currentQuestion.id);
    const nextFlagged = !currentlyFlagged
      ? [...attempt.flagged, currentQuestion.id]
      : attempt.flagged.filter((id) => id !== currentQuestion.id);

    setSavingStatus('saving');
    setPayload((prev) => ({
      ...prev,
      attempt: {
        ...prev.attempt,
        flagged: nextFlagged,
      },
    }));

    try {
      await saveStudentAttemptAnswer(
        uid,
        exam.id,
        payloadRef.current.attempt.answers,
        nextFlagged
      );
      setSavingStatus('saved');
    } catch {
      // ignore
    }
  };

  const handleOpenConfirmSubmit = async () => {
    if (currentQuestion?.type === 'ESAI') {
      const currentText = attempt.answers[currentQuestion.id];
      if (typeof currentText === 'string') {
        await flushEssaySave(currentQuestion.id, currentText);
      }
    }
    setShowConfirmSubmit(true);
  };

  const handleCheckUnlock = async () => {
    setCheckingUnlock(true);
    try {
      const fresh = await fetchStudentLatestAttempt(uid, exam);
      if (!fresh) {
        onExit();
        return;
      }
      setPayload((prev) => ({ ...prev, attempt: fresh.attempt }));
      setRemainingSeconds(fresh.remainingSeconds);
      if (fresh.attempt.status === 'SELESAI') {
        onSubmitted(fresh.attempt);
      } else if (fresh.attempt.status === 'SEDANG_UJIAN') {
        await enterFullscreen();
      }
    } finally {
      setCheckingUnlock(false);
    }
  };

  const answeredCount = questions.filter((q) =>
    isQuestionAnswered(q, attempt.answers)
  ).length;
  const flaggedCount = attempt.flagged.length;
  const unansweredCount = Math.max(0, questions.length - answeredCount);

  const timerUrgent = remainingSeconds <= 60;
  const timerWarning = remainingSeconds > 60 && remainingSeconds <= 300;

  return (
    <div className="min-h-screen flex flex-col bg-[#FBFBFD] text-[#0B1320] exam-protected no-print-exam">
      {/* Unified Frosted Top Bar */}
      <AppNavbar
        centerSlot={
          <div className="hidden md:block text-center min-w-0 max-w-md">
            <p className="text-sm font-bold text-[#0B1320] truncate font-display">
              {exam.subject} — {exam.title}
            </p>
            <p className="text-xs text-[#64748B] truncate tabular-nums">
              {student.nama} · {student.nisn} · {student.kelas}
            </p>
          </div>
        }
        rightSlot={
          <>
            <div
              className={`hidden sm:flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border tabular-nums ${
                attempt.tabViolations > 0
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-[#F8FAFC] border-[#E5EAF0] text-[#64748B]'
              }`}
            >
              {attempt.tabViolations > 0 ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
              <span className="whitespace-nowrap">
                Tab {attempt.tabViolations}/{attempt.maxViolations}
              </span>
            </div>

            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-mono tabular-nums text-xs sm:text-sm font-bold ${
                timerUrgent
                  ? 'bg-red-50 border-red-300 text-red-700'
                  : timerWarning
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-[#0B1320] border-[#0B1320] text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{formatDuration(remainingSeconds)}</span>
            </div>

            <div className="hidden lg:flex items-center border border-[#D0D7DE] rounded-full overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => setFontScale('normal')}
                className={`px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  fontScale === 'normal'
                    ? 'bg-[#006BFF] text-white'
                    : 'bg-white text-[#64748B] hover:bg-[#F8FAFC]'
                }`}
                aria-label="Ukuran huruf normal"
              >
                A
              </button>
              <button
                type="button"
                onClick={() => setFontScale('large')}
                className={`px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  fontScale === 'large'
                    ? 'bg-[#006BFF] text-white'
                    : 'bg-white text-[#64748B] hover:bg-[#F8FAFC]'
                }`}
                aria-label="Ukuran huruf besar"
              >
                A+
              </button>
            </div>

            <button
              type="button"
              onClick={handleOpenConfirmSubmit}
              disabled={isLocked}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-slate-300 rounded-full transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Kumpulkan</span>
            </button>
          </>
        }
        mobileSubBar={
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-[#0B1320] truncate">
              {exam.subject}
            </span>
            <span className="text-[#64748B] truncate shrink-0">
              {student.nama}
            </span>
          </div>
        }
      />

      <AnimatePresence>
        {shortcutToast && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            role="status"
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-2rem)] px-4 py-2.5 bg-[#0B1320] text-white text-xs sm:text-sm font-medium rounded-full shadow-lg flex items-center gap-2"
          >
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="truncate">{shortcutToast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Two-Zone Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: APPLE_EASE }}
          className="lg:col-span-8 min-w-0 bg-white border border-black/[0.06] rounded-[24px] sm:rounded-[28px] p-4 sm:p-8 flex flex-col justify-between min-h-[420px] sm:min-h-[480px] shadow-[0_16px_44px_rgba(11,19,32,0.05)]"
        >
          {currentQuestion ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={currentQuestion.id}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.18, ease: APPLE_EASE }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 sm:mb-6 border-b border-black/[0.06]">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                    <span className="text-sm font-bold text-[#0B1320] font-mono tabular-nums">
                      Soal {currentIndex + 1} dari {questions.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#006BFF]">
                      {currentQuestion.type === 'ESAI' ? 'Soal Esai / Uraian' : 'Pilihan Ganda'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Bobot {currentQuestion.points} poin</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 font-medium">
                      {savingStatus === 'saving' ? 'Menyimpan...' : 'Tersimpan otomatis'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleFlag}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-full border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      attempt.flagged.includes(currentQuestion.id)
                        ? 'bg-amber-50 border-amber-300 text-amber-800'
                        : 'bg-white border-[#D0D7DE] text-[#64748B] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>
                      {attempt.flagged.includes(currentQuestion.id)
                        ? 'Ditandai Ragu-ragu'
                        : 'Ragu-ragu'}
                    </span>
                  </button>
                </div>

                <p
                  className={`text-[#0B1320] leading-relaxed whitespace-pre-line break-words ${
                    currentQuestion.imageUrl ? 'mb-4 sm:mb-5' : 'mb-6 sm:mb-7'
                  } ${
                    fontScale === 'large' ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'
                  }`}
                >
                  {currentQuestion.prompt}
                </p>

                {currentQuestion.imageUrl && (
                  <div className="mb-6 sm:mb-7">
                    <button
                      type="button"
                      onClick={() => setZoomImageSrc(currentQuestion.imageUrl!)}
                      className="group relative block w-full rounded-2xl border border-black/[0.06] bg-[#F8FAFC] p-3 hover:border-[#006BFF]/50 transition-colors cursor-zoom-in text-center"
                      title="Klik untuk memperbesar gambar"
                    >
                      <img
                        src={currentQuestion.imageUrl}
                        alt={`Ilustrasi Soal ${currentIndex + 1}`}
                        className="max-h-[300px] sm:max-h-[340px] w-auto max-w-full mx-auto rounded-xl object-contain"
                      />
                      <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] group-hover:text-[#006BFF] transition-colors">
                        <ZoomIn className="w-3.5 h-3.5" />
                        <span>Klik gambar untuk memperbesar</span>
                      </span>
                    </button>
                  </div>
                )}

                {currentQuestion.type === 'ESAI' ? (
                  <div className="space-y-2">
                    <label
                      htmlFor={`essay-${currentQuestion.id}`}
                      className="block text-xs font-semibold text-[#0B1320]"
                    >
                      Jawaban
                    </label>
                    <textarea
                      id={`essay-${currentQuestion.id}`}
                      rows={7}
                      value={
                        typeof attempt.answers[currentQuestion.id] === 'string'
                          ? (attempt.answers[currentQuestion.id] as string)
                          : ''
                      }
                      onChange={(e) => handleEssayChange(e.target.value)}
                      onBlur={(e) => flushEssaySave(currentQuestion.id, e.target.value)}
                      placeholder="Tulis jawaban di sini..."
                      className={`w-full p-4 rounded-2xl border border-[#D0D7DE] bg-[#F8FAFC] focus:bg-white text-[#0B1320] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-transparent transition-all ${
                        fontScale === 'large' ? 'text-base sm:text-lg' : 'text-sm sm:text-base'
                      }`}
                    />
                    <div className="flex items-center justify-between text-xs text-[#64748B] tabular-nums">
                      <span>Tersimpan otomatis</span>
                      <span>
                        {typeof attempt.answers[currentQuestion.id] === 'string'
                          ? (attempt.answers[currentQuestion.id] as string).length
                          : 0}{' '}
                        / 5.000
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {currentQuestion.options.map((opt, idx) => {
                      const isSelected = attempt.answers[currentQuestion.id] === idx;
                      return (
                        <motion.button
                          key={idx}
                          type="button"
                          onClick={() => handleSelectOption(idx)}
                          whileHover={{ scale: 1.005 }}
                          whileTap={{ scale: 0.992 }}
                          transition={{ duration: 0.14, ease: APPLE_EASE }}
                          className={`w-full text-left p-3.5 sm:p-4 rounded-2xl border transition-colors flex items-start gap-3 sm:gap-3.5 min-h-[52px] cursor-pointer ${
                            isSelected
                              ? 'bg-[#EEF4FF] border-[#006BFF] text-[#0B1320]'
                              : 'bg-white border-[#E5EAF0] hover:border-[#006BFF]/50 hover:bg-[#F8FAFC] text-[#0B1320]'
                          }`}
                        >
                          <span
                            className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-bold font-mono shrink-0 mt-0.5 transition-colors ${
                              isSelected
                                ? 'bg-[#006BFF] text-white'
                                : 'bg-[#F8FAFC] text-[#64748B] border border-[#E5EAF0]'
                            }`}
                          >
                            {OPTION_LETTERS[idx]}
                          </span>
                          <span
                            className={`leading-relaxed break-words min-w-0 ${
                              fontScale === 'large' ? 'text-base sm:text-lg' : 'text-sm sm:text-base'
                            }`}
                          >
                            {opt}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="text-center py-12 text-[#64748B]">
              Belum ada soal pada ujian ini.
            </div>
          )}

          <div className="mt-8 pt-5 border-t border-[#E5EAF0] flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
              className="px-4 py-2.5 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Sebelumnya</span>
            </button>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() =>
                  setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))
                }
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenConfirmSubmit}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Selesai & Kumpulkan</span>
              </button>
            )}
          </div>
        </motion.section>

        <motion.aside
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.08, ease: APPLE_EASE }}
          className="lg:col-span-4 min-w-0 space-y-5"
        >
          <div className="bg-white border border-black/[0.06] rounded-[24px] sm:rounded-[28px] p-4 sm:p-5 shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-black/[0.06]">
              <h2 className="text-sm font-bold text-[#0B1320] font-display">
                Navigasi Nomor Soal
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#006BFF] font-semibold">
                {answeredCount}/{questions.length} Terjawab
              </span>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isAnswered = isQuestionAnswered(q, attempt.answers);
                const isFlagged = attempt.flagged.includes(q.id);
                const isCurrent = idx === currentIndex;

                let styleClass =
                  'bg-white border-[#E5EAF0] text-[#476788] hover:bg-[#F8FAFC]';
                if (isFlagged) {
                  styleClass = 'bg-amber-50 border-amber-400 text-amber-900';
                } else if (isAnswered) {
                  styleClass = 'bg-[#006BFF] border-[#006BFF] text-white';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    title={q.type === 'ESAI' ? `Soal ${idx + 1} (Esai)` : `Soal ${idx + 1} (PG)`}
                    className={`h-10 rounded-xl border font-mono tabular-nums text-xs font-semibold transition-colors cursor-pointer relative ${styleClass} ${
                      isCurrent ? 'ring-2 ring-[#0B3558] ring-offset-1' : ''
                    }`}
                  >
                    {idx + 1}
                    {q.type === 'ESAI' && (
                      <span className="block text-[9px] font-sans leading-none opacity-80">
                        Esai
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 pt-4 border-t border-[#E5EAF0] grid grid-cols-3 gap-2 text-xs text-[#476788]">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-[#006BFF] inline-block shrink-0" />
                <span>Terjawab</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-100 border border-amber-400 inline-block shrink-0" />
                <span>Ragu</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-white border border-[#D0D7DE] inline-block shrink-0" />
                <span>Kosong</span>
              </div>
            </div>
            {fullscreenSupported && !isFullscreen && (
              <button
                type="button"
                onClick={() => enterFullscreen()}
                className="mt-4 w-full px-3.5 py-2 text-xs font-semibold text-[#006BFF] bg-[#EBF3FF] border border-[#BFDBFE] rounded-xl hover:bg-[#DBEAFE] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Layar Penuh</span>
              </button>
            )}
          </div>
        </motion.aside>
      </main>

      <AnimatePresence>
        {!isLocked && warning?.active && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-[#0B1320]/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.24, ease: APPLE_EASE }}
              className="max-w-md w-full bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-7 text-center space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl"
            >
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-semibold text-amber-700 mb-1 tabular-nums">
                  Pelanggaran {attempt.tabViolations}/{attempt.maxViolations}
                </p>
                <h2 className="text-lg font-bold text-[#0B1320] font-display">
                  Keluar dari Halaman Ujian
                </h2>
                <p className="text-sm text-[#64748B] mt-1.5 leading-relaxed">
                  {warning.reason} Tercatat di pengawas. Batas {attempt.maxViolations}× akan mengunci ujian.
                </p>
              </div>

              <button
                type="button"
                onClick={dismissWarning}
                className="w-full px-5 py-3 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full transition-colors cursor-pointer"
              >
                Lanjutkan Ujian
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isLocked && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-[#0B1320]/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.24, ease: APPLE_EASE }}
              className="max-w-md w-full bg-white border border-red-200 rounded-[28px] p-5 sm:p-7 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl"
            >
              <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <div className="text-center">
                <p className="text-xs font-semibold text-red-700 mb-1 tabular-nums">
                  Terkunci ({attempt.tabViolations}/{attempt.maxViolations})
                </p>
                <h2 className="text-lg font-bold text-[#0B1320] font-display">
                  Ujian Terkunci
                </h2>
                <p className="text-sm text-[#64748B] mt-1.5 leading-relaxed">
                  Hubungi pengawas untuk membuka kunci ujian Anda.
                </p>
              </div>

              <div className="p-3.5 bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl text-xs text-[#64748B] space-y-0.5">
                <p className="font-semibold text-[#0B1320]">
                  {student.nama} ({student.nisn})
                </p>
                <p>{student.kelas} · {student.ruang}</p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleCheckUnlock}
                  disabled={checkingUnlock}
                  className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${checkingUnlock ? 'animate-spin' : ''}`} />
                  <span>{checkingUnlock ? 'Memeriksa...' : 'Periksa Status Buka Kunci'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (document.fullscreenElement) {
                      document.exitFullscreen().catch(() => {});
                    }
                    onExit();
                  }}
                  className="px-4 py-2.5 text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                >
                  Keluar
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showConfirmSubmit && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-40 bg-[#0B1320]/50 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.22, ease: APPLE_EASE }}
              className="max-w-md w-full bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EEF4FF] text-[#006BFF] flex items-center justify-center shrink-0">
                  <AlertOctagon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#0B1320] font-display">
                    Kumpulkan Jawaban Ujian?
                  </h2>
                  <p className="text-sm text-[#64748B] mt-1">
                    Setelah dikumpulkan, jawaban tidak bisa diubah lagi.
                  </p>
                </div>
              </div>

              <div className="p-4 bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl grid grid-cols-3 gap-3 text-center tabular-nums">
                <div>
                  <p className="text-xs text-[#64748B]">Terjawab</p>
                  <p className="text-lg font-bold text-[#006BFF] font-mono">{answeredCount}</p>
                </div>
                <div>
                  <p className="text-xs text-[#64748B]">Ragu-ragu</p>
                  <p className="text-lg font-bold text-amber-600 font-mono">{flaggedCount}</p>
                </div>
                <div>
                  <p className="text-xs text-[#64748B]">Kosong</p>
                  <p className="text-lg font-bold text-[#0B1320] font-mono">{unansweredCount}</p>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setShowConfirmSubmit(false)}
                  disabled={submitting}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  Periksa Lagi
                </button>
                <button
                  type="button"
                  onClick={executeFinalSubmit}
                  disabled={submitting}
                  className="w-full sm:w-auto px-5 py-2.5 sm:py-2 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full cursor-pointer transition-colors"
                >
                  {submitting ? 'Mengumpulkan...' : 'Ya, Kumpulkan Sekarang'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {zoomImageSrc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: APPLE_EASE }}
            role="dialog"
            aria-modal="true"
            onClick={() => setZoomImageSrc(null)}
            className="fixed inset-0 z-50 bg-[#0B1320]/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.2, ease: APPLE_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl w-full bg-white rounded-3xl p-3 sm:p-4 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setZoomImageSrc(null)}
                aria-label="Tutup pratinjau gambar"
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-[#0B1320]/80 text-white hover:bg-[#0B1320] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <img
                src={zoomImageSrc}
                alt="Gambar soal diperbesar"
                className="max-h-[82vh] w-auto max-w-full mx-auto rounded-2xl object-contain"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
