import React, { useEffect, useRef, useState } from 'react';
import { signInAnonymously, type User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  extractGradePrefix,
  fetchActivePublicExams,
  lookupStudentByUniqueCode,
  studentVerifyAndLoadExam,
} from '../services/examFirestore';
import type { ExamPublic, StudentExamPayload, StudentPublic } from '../types';
import { AppNavbar } from './AppNavbar';

interface StudentLoginViewProps {
  user: User | null;
  isAdmin: boolean;
  isDeveloper: boolean;
  onSuccess: (payload: StudentExamPayload) => void;
  onOpenProctor: () => void;
}

const SAMPLE_STUDENTS = [
  { kodeUnik: 'SMP9A01', nama: 'Ahmad Fauzan Pratama', kelas: 'IX A', grade: 'IX' },
  { kodeUnik: 'SMP9A02', nama: 'Siti Rahmawati', kelas: 'IX A', grade: 'IX' },
  { kodeUnik: 'SMP8A01', nama: 'Fajar Nugroho', kelas: 'VIII A', grade: 'VIII' },
  { kodeUnik: 'SMP7A01', nama: 'Intan Permata Sari', kelas: 'VII A', grade: 'VII' },
];

const APPLE_EASE = [0.22, 1, 0.36, 1] as const;

export const StudentLoginView: React.FC<StudentLoginViewProps> = ({
  user,
  isAdmin,
  isDeveloper,
  onSuccess,
  onOpenProctor,
}) => {
  const [exams, setExams] = useState<ExamPublic[]>([]);
  const [loadingInit, setLoadingInit] = useState(false);
  const [connectingSession, setConnectingSession] = useState(false);
  const [anonAuthError, setAnonAuthError] = useState<string | null>(null);

  const [kodeUnik, setKodeUnik] = useState('');
  const [matchedStudent, setMatchedStudent] = useState<StudentPublic | null>(null);
  const [lookingUpStudent, setLookingUpStudent] = useState(false);
  const [lookupNotFound, setLookupNotFound] = useState(false);

  const [sessionFilter, setSessionFilter] = useState('ALL');
  const [examId, setExamId] = useState('');
  const [token, setToken] = useState('');

  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showHelper, setShowHelper] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const codeInputRef = useRef<HTMLInputElement>(null);

  // Automatically create an anonymous Firebase session when student has no auth session
  const ensureStudentSession = async () => {
    if (auth.currentUser) return;
    setConnectingSession(true);
    setAnonAuthError(null);
    try {
      await signInAnonymously(auth);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAnonAuthError(
          'Akses tamu (Anonymous Auth) belum diaktifkan oleh Admin di Firebase Console.'
        );
      } else {
        setAnonAuthError('Gagal terhubung ke server ujian. Periksa koneksi internet Anda.');
      }
    } finally {
      setConnectingSession(false);
    }
  };

  useEffect(() => {
    if (!user) {
      void ensureStudentSession();
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setExams([]);
      setExamId('');
      return;
    }
    let active = true;
    setLoadingInit(true);
    setError(null);
    fetchActivePublicExams(isDeveloper)
      .then((list) => {
        if (!active) return;
        setExams(list);
        if (list.length > 0) {
          setExamId((prev) =>
            prev && list.some((e) => e.id === prev) ? prev : list[0].id
          );
        }
      })
      .catch(() => {
        if (!active) return;
        setError('Gagal memuat daftar ujian.');
      })
      .finally(() => {
        if (active) setLoadingInit(false);
      });
    return () => {
      active = false;
    };
  }, [user, isDeveloper]);

  // Automatic student profile lookup whenever Kode Unik changes
  useEffect(() => {
    const clean = kodeUnik.trim().toUpperCase();
    if (!user || clean.length < 4) {
      setMatchedStudent(null);
      setLookupNotFound(false);
      setLookingUpStudent(false);
      return;
    }

    let cancelled = false;
    setLookingUpStudent(true);
    setLookupNotFound(false);

    const timer = window.setTimeout(async () => {
      try {
        const stu = await lookupStudentByUniqueCode(clean);
        if (cancelled) return;
        setMatchedStudent(stu);
        setLookupNotFound(!stu);
        if (stu && exams.length > 0) {
          const stuGrade = extractGradePrefix(stu.kelas);
          const matching =
            exams.find((ex) => ex.gradeLevel === stuGrade) ||
            exams.find((ex) => ex.gradeLevel === 'SEMUA');
          if (matching) {
            setExamId((prev) => {
              const current = exams.find((x) => x.id === prev);
              if (
                current &&
                (current.gradeLevel === stuGrade || current.gradeLevel === 'SEMUA')
              ) {
                return prev;
              }
              return matching.id;
            });
          }
        }
      } catch {
        if (!cancelled) {
          setMatchedStudent(null);
        }
      } finally {
        if (!cancelled) setLookingUpStudent(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [kodeUnik, user, exams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let activeUser = auth.currentUser;
    if (!activeUser) {
      await ensureStudentSession();
      activeUser = auth.currentUser;
    }
    if (!activeUser) {
      setError(anonAuthError || 'Menghubungkan ke server ujian. Silakan coba lagi.');
      return;
    }

    if (!kodeUnik.trim() || !examId || !token.trim()) {
      setError('Lengkapi Kode Unik siswa, mata pelajaran, dan token ujian.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = await studentVerifyAndLoadExam({
        user: activeUser,
        kodeUnik: kodeUnik.trim().toUpperCase(),
        examId,
        token: token.trim().toUpperCase(),
      });
      onSuccess(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke ujian.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFillSampleStudent = (stu: (typeof SAMPLE_STUDENTS)[number]) => {
    setKodeUnik(stu.kodeUnik);
    setError(null);
    const matching =
      exams.find((ex) => ex.gradeLevel === stu.grade) ||
      exams.find((ex) => ex.gradeLevel === 'SEMUA');
    if (matching) {
      setExamId(matching.id);
      if (matching.id === 'exam-mtk-9') setToken('MTK2026');
      else if (matching.id === 'exam-bin-9') setToken('BIN2026');
      else if (matching.id === 'exam-ipa-all') setToken('IPA2026');
    }
  };

  const handleOpenLoginModal = () => {
    setError(null);
    setShowLoginModal(true);
    if (!auth.currentUser) {
      void ensureStudentSession();
    }
  };

  useEffect(() => {
    if (!showLoginModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowLoginModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const focusTimer = window.setTimeout(() => {
      if (user && exams.length > 0) {
        codeInputRef.current?.focus();
      }
    }, 220);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [showLoginModal, user, exams.length]);

  const sessionNames = Array.from(
    new Set(exams.map((ex) => ex.sessionName).filter((v): v is string => Boolean(v)))
  );
  const visibleExams =
    sessionFilter === 'ALL'
      ? exams
      : exams.filter((ex) => ex.sessionName === sessionFilter);

  const selectedExam =
    visibleExams.find((e) => e.id === examId) || exams.find((e) => e.id === examId);

  return (
    <div className="min-h-screen flex flex-col bg-[#FBFBFD] text-[#0B1320] relative overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[560px] bg-[radial-gradient(ellipse_75%_55%_at_20%_-10%,rgba(0,107,255,0.08),transparent_70%),radial-gradient(ellipse_60%_50%_at_85%_10%,rgba(5,150,105,0.07),transparent_70%)]"
      />

      <AppNavbar
        brandHref="#beranda"
        centerSlot={
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#475569]">
            <a
              href="#beranda"
              className="hover:text-[#0B1320] transition-colors whitespace-nowrap shrink-0"
            >
              Beranda
            </a>
            <button
              type="button"
              onClick={handleOpenLoginModal}
              className="hover:text-[#0B1320] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Masuk Ujian
            </button>
            <a
              href="#panduan"
              className="hover:text-[#0B1320] transition-colors whitespace-nowrap shrink-0"
            >
              Alur Ujian
            </a>
          </nav>
        }
        rightSlot={
          <motion.button
            type="button"
            onClick={onOpenProctor}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            transition={{ duration: 0.16, ease: APPLE_EASE }}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] rounded-full transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Panel Guru &amp; Pengawas
          </motion.button>
        }
      />

      <main id="beranda" className="relative z-10 flex-1">
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-14 lg:pt-16 lg:pb-20 space-y-10 lg:space-y-12">
          <div className="max-w-3xl space-y-6">
            <div className="space-y-4">
              <motion.p
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.42, ease: APPLE_EASE }}
                className="text-xs sm:text-sm font-semibold text-[#059669]"
              >
                Portal Asesmen Digital · Kurikulum Merdeka
              </motion.p>
              <motion.h1
                initial={{ opacity: 0, y: 18, filter: 'blur(4px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                transition={{ duration: 0.55, delay: 0.05, ease: APPLE_EASE }}
                className="font-bold text-[#0B1320] font-display leading-[1.1] tracking-tight"
                style={{
                  fontSize: 'clamp(1.85rem, 4.2vw, 3.5rem)',
                  textWrap: 'balance',
                }}
              >
                Selamat datang pada portal ujian SMP Modern NU Plemahan.
              </motion.h1>
              <motion.p
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.48, delay: 0.12, ease: APPLE_EASE }}
                className="text-base sm:text-lg text-[#475569] max-w-xl leading-relaxed"
              >
                Cukup masukkan kode unik peserta tanpa perlu akun Google. Data diri terisi otomatis dan siap ujian.
              </motion.p>
            </div>

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, delay: 0.18, ease: APPLE_EASE }}
              className="flex flex-wrap items-center gap-3 sm:gap-4"
            >
              <motion.button
                type="button"
                onClick={handleOpenLoginModal}
                whileHover={{ y: -1, scale: 1.015 }}
                whileTap={{ scale: 0.98 }}
                transition={{ duration: 0.16, ease: APPLE_EASE }}
                className="px-6 py-3.5 text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] rounded-full flex items-center gap-2 cursor-pointer shadow-[0_10px_24px_rgba(11,19,32,0.16)]"
              >
                <span>Mulai Masuk Ujian</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>

              <button
                type="button"
                onClick={onOpenProctor}
                className="px-4 py-3 text-sm font-semibold text-[#0B1320] hover:text-[#006BFF] transition-colors cursor-pointer"
              >
                Masuk sebagai Guru / Pengawas →
              </button>
            </motion.div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.975 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.2, ease: APPLE_EASE }}
              whileHover={{ y: -4 }}
              className="rounded-[24px] bg-[#ECF7F0] border border-[#059669]/15 p-6 flex flex-col justify-between min-h-[164px]"
            >
              <img
                src="/assets/aistudio/SMP_Logo__Tanpa_Kompres__a32fc1aa.png"
                alt="Logo SMP Modern NU Plemahan Kediri"
                className="w-11 h-11 object-contain"
              />
              <div className="mt-5">
                <p className="text-sm font-bold text-[#0B1320]">Resmi Sekolah</p>
                <p className="text-xs sm:text-sm text-[#334155] mt-0.5">
                  SMP Modern NU Plemahan Kediri
                </p>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.975 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.27, ease: APPLE_EASE }}
              whileHover={{ y: -4 }}
              className="rounded-[24px] bg-[#EEF4FF] border border-[#006BFF]/12 p-6 flex flex-col justify-between min-h-[164px]"
            >
              <div className="w-10 h-10 rounded-2xl bg-white text-[#006BFF] flex items-center justify-center shadow-xs">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="mt-5">
                <p className="text-sm font-bold text-[#0B1320]">Ruang Ujian Aman</p>
                <p className="text-xs sm:text-sm text-[#334155] mt-0.5">
                  Layar penuh &amp; pantauan aktif
                </p>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.975 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.34, ease: APPLE_EASE }}
              whileHover={{ y: -4 }}
              className="rounded-[24px] bg-[#0B1320] text-white p-6 flex flex-col justify-between min-h-[164px]"
            >
              <div className="w-10 h-10 rounded-2xl bg-white/10 text-emerald-400 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="mt-5">
                <p className="text-sm font-bold text-white">Simpan Otomatis</p>
                <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                  PG &amp; Esai tersimpan real-time
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Pop-up Modal: Masuk Ruang Ujian (Kode Unik Saja) */}
        <AnimatePresence>
          {showLoginModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: APPLE_EASE }}
              onClick={() => setShowLoginModal(false)}
              role="dialog"
              aria-modal="true"
              aria-labelledby="exam-login-modal-title"
              className="fixed inset-0 z-50 bg-[#0B1320]/45 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={{ duration: 0.24, ease: APPLE_EASE }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md bg-white border border-black/[0.06] rounded-[28px] shadow-[0_24px_60px_rgba(11,19,32,0.18)] max-h-[90vh] flex flex-col overflow-hidden"
              >
                <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-black/[0.06] flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <h2
                      id="exam-login-modal-title"
                      className="text-base sm:text-lg font-bold text-[#0B1320] font-display truncate"
                    >
                      Masuk Ruang Ujian
                    </h2>
                    <p className="text-xs font-medium text-[#006BFF] mt-0.5">
                      Cukup Kode Unik Siswa &amp; Token Ujian
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLoginModal(false)}
                    aria-label="Tutup jendela masuk ujian"
                    className="p-2 -mr-1 text-[#64748B] hover:text-[#0B1320] hover:bg-[#F1F5F9] rounded-full transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                  <AnimatePresence mode="wait">
                    {(error || anonAuthError) && (
                      <motion.div
                        key="login-error"
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.18, ease: APPLE_EASE }}
                        role="alert"
                        className="p-3 rounded-2xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 space-y-1.5"
                      >
                        <p>{error || anonAuthError}</p>
                        {anonAuthError && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => void ensureStudentSession()}
                              className="px-3 py-1 text-xs font-semibold bg-white border border-red-200 rounded-full text-red-800 hover:bg-red-100 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Coba Hubungkan Ulang</span>
                            </button>
                            <a
                              href="https://console.firebase.google.com/project/idyllic-toolbox-pdrm3/authentication/providers"
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs underline font-semibold text-red-900"
                            >
                              Aktifkan Anonymous Auth
                            </a>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {(connectingSession || (loadingInit && exams.length === 0)) ? (
                    <div className="space-y-3.5 py-1" aria-label="Memuat daftar ujian">
                      <div className="h-11 rounded-2xl portal-shimmer" />
                      <div className="h-11 rounded-2xl portal-shimmer" />
                      <div className="h-11 rounded-2xl portal-shimmer" />
                      <div className="h-12 rounded-full portal-shimmer mt-2" />
                      <p className="text-center text-xs text-[#64748B] pt-1">
                        Menyiapkan ruang ujian...
                      </p>
                    </div>
                  ) : !loadingInit && user && exams.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2.5">
                      <p className="font-semibold">Belum ada ujian aktif.</p>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowLoginModal(false);
                            onOpenProctor();
                          }}
                          className="px-4 py-2 font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full cursor-pointer transition-colors"
                        >
                          Buka Panel Guru &amp; Pengawas
                        </button>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleSubmit} className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="kode-unik-input"
                          className="block text-xs font-semibold text-[#0B1320] mb-1"
                        >
                          Kode Unik Peserta
                        </label>
                        <input
                          ref={codeInputRef}
                          id="kode-unik-input"
                          type="text"
                          value={kodeUnik}
                          onChange={(e) => setKodeUnik(e.target.value.toUpperCase())}
                          placeholder="Contoh: AHMAD9A42"
                          className="w-full px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-transparent transition-all"
                          autoComplete="off"
                        />
                      </div>

                      {/* Auto-filled Student Identity Preview */}
                      <AnimatePresence mode="wait">
                        {lookingUpStudent ? (
                          <motion.div
                            key="lookup-loading"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="px-3.5 py-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#64748B]"
                          >
                            Mencari data siswa...
                          </motion.div>
                        ) : matchedStudent ? (
                          <motion.div
                            key="lookup-found"
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            className="p-3.5 rounded-2xl bg-[#ECF7F0] border border-[#059669]/20 space-y-1"
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold text-[#059669]">
                              <UserCheck className="w-4 h-4" />
                              <span>Data Peserta Ditemukan</span>
                            </div>
                            <p className="text-sm font-bold text-[#0B1320]">
                              {matchedStudent.nama}
                            </p>
                            <p className="text-xs text-[#334155] tabular-nums">
                              NISN {matchedStudent.nisn} · Kelas {matchedStudent.kelas} ·{' '}
                              {matchedStudent.ruang}
                            </p>
                          </motion.div>
                        ) : lookupNotFound ? (
                          <motion.div
                            key="lookup-missing"
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            className="px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800"
                          >
                            Kode unik belum cocok. Pastikan huruf/angka sesuai kartu peserta.
                          </motion.div>
                        ) : null}
                      </AnimatePresence>

                      {sessionNames.length > 1 && (
                        <div>
                          <label
                            htmlFor="session-filter"
                            className="block text-xs font-semibold text-[#0B1320] mb-1"
                          >
                            Sesi Ujian
                          </label>
                          <select
                            id="session-filter"
                            value={sessionFilter}
                            onChange={(e) => {
                              const nextSes = e.target.value;
                              setSessionFilter(nextSes);
                              const nextList =
                                nextSes === 'ALL'
                                  ? exams
                                  : exams.filter((ex) => ex.sessionName === nextSes);
                              if (
                                nextList.length > 0 &&
                                !nextList.some((x) => x.id === examId)
                              ) {
                                setExamId(nextList[0].id);
                              }
                            }}
                            className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] transition-all"
                          >
                            <option value="ALL">Semua Sesi ({exams.length})</option>
                            {sessionNames.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="exam-select"
                          className="block text-xs font-semibold text-[#0B1320] mb-1"
                        >
                          Mata Pelajaran
                        </label>
                        <select
                          id="exam-select"
                          value={examId}
                          onChange={(e) => setExamId(e.target.value)}
                          disabled={loadingInit || visibleExams.length === 0}
                          className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] transition-all"
                        >
                          {loadingInit ? (
                            <option value="">Memuat...</option>
                          ) : (
                            visibleExams.map((ex) => (
                              <option key={ex.id} value={ex.id}>
                                {ex.subject}
                                {ex.sessionName ? ` · ${ex.sessionName}` : ''} (Kelas{' '}
                                {ex.gradeLevel})
                              </option>
                            ))
                          )}
                        </select>
                        {selectedExam && (
                          <p className="mt-1.5 text-xs text-[#64748B] tabular-nums">
                            {selectedExam.startTime && selectedExam.endTime
                              ? `${selectedExam.startTime}–${selectedExam.endTime} · `
                              : ''}
                            {selectedExam.room ? `${selectedExam.room} · ` : ''}
                            {selectedExam.durationMinutes} mnt · {selectedExam.questionCount}{' '}
                            soal
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="token-input"
                          className="block text-xs font-semibold text-[#0B1320] mb-1"
                        >
                          Token Ujian
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="token-input"
                            type="text"
                            value={token}
                            onChange={(e) => setToken(e.target.value.toUpperCase())}
                            placeholder="MTK2026"
                            className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono uppercase tracking-wider bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-transparent transition-all"
                            autoComplete="off"
                          />
                        </div>
                      </div>

                      <motion.button
                        type="submit"
                        disabled={submitting || loadingInit || exams.length === 0}
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.98 }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        className="w-full px-5 py-3.5 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-slate-300 rounded-full transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-[0_8px_20px_rgba(0,107,255,0.2)]"
                      >
                        <span>{submitting ? 'Memverifikasi...' : 'Lanjutkan'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </motion.button>
                    </form>
                  )}

                  {isDeveloper && (
                    <div className="pt-2 border-t border-black/[0.06]">
                      <button
                        type="button"
                        onClick={() => setShowHelper((v) => !v)}
                        className="text-xs font-medium text-[#64748B] hover:text-[#006BFF] cursor-pointer transition-colors"
                      >
                        {showHelper ? 'Tutup kode uji coba' : 'Contoh kode unik uji coba (Developer)'}
                      </button>

                      <AnimatePresence>
                        {showHelper && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.22, ease: APPLE_EASE }}
                            className="overflow-hidden"
                          >
                            <div className="mt-2.5 border border-[#E2E8F0] rounded-2xl divide-y divide-[#E2E8F0] bg-[#F8FAFC]">
                              {SAMPLE_STUDENTS.map((stu) => (
                                <button
                                  key={stu.kodeUnik}
                                  type="button"
                                  onClick={() => handleFillSampleStudent(stu)}
                                  className="w-full px-3.5 py-2.5 text-left hover:bg-[#EBF3FF]/70 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors"
                                >
                                  <span className="font-semibold text-[#0B1320] truncate">
                                    {stu.nama} ({stu.kelas})
                                  </span>
                                  <span className="font-mono font-bold text-[#006BFF] shrink-0">
                                    {stu.kodeUnik}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Minimalist 3-Step Flow */}
        <section id="panduan" className="border-t border-black/[0.06] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-14">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.45, ease: APPLE_EASE }}
              className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6"
            >
              <div className="p-6 rounded-[24px] bg-[#FBFBFD] border border-black/[0.05]">
                <span className="text-xs font-bold text-[#006BFF]">01</span>
                <h3 className="text-base font-bold text-[#0B1320] mt-2 font-display">
                  Masukkan Kode Unik
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B] mt-1 leading-relaxed">
                  Ketik kode unik dari kartu ujian. Nama, kelas, dan ruang langsung terisi otomatis tanpa akun Google.
                </p>
              </div>

              <div className="p-6 rounded-[24px] bg-[#FBFBFD] border border-black/[0.05]">
                <span className="text-xs font-bold text-[#006BFF]">02</span>
                <h3 className="text-base font-bold text-[#0B1320] mt-2 font-display">
                  Pilih Mapel &amp; Token
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B] mt-1 leading-relaxed">
                  Pilih mata pelajaran aktif dan masukkan token ujian dari pengawas ruang.
                </p>
              </div>

              <div className="p-6 rounded-[24px] bg-[#FBFBFD] border border-black/[0.05]">
                <span className="text-xs font-bold text-[#006BFF]">03</span>
                <h3 className="text-base font-bold text-[#0B1320] mt-2 font-display">
                  Kerjakan dengan Fokus
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B] mt-1 leading-relaxed">
                  Jawaban tersimpan otomatis secara real-time pada mode layar penuh.
                </p>
              </div>
            </motion.div>
          </div>
        </section>
      </main>

      <footer className="border-t border-black/[0.06] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B]">
          <span>SMP Modern NU Plemahan Kediri</span>
          <span>Portal Ujian Sekolah</span>
        </div>
      </footer>
    </div>
  );
};
