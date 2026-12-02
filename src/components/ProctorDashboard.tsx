import React, { useCallback, useEffect, useState } from 'react';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  ArrowLeft,
  Database,
  KeyRound,
  LogOut,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider, teacherUsernameToEmail } from '../firebase';
import {
  SEED_EXAM_IDS,
  SEED_SESSION_IDS,
  SEED_STUDENT_IDS,
  developerPurgeSeedData,
  developerSeedDemoData,
  loadAdminOverviewOnce,
  subscribeAttemptsRealtime,
} from '../services/examFirestore';
import type {
  AdminOverviewPayload,
  SchoolAdminAccount,
  StaffRole,
  TeacherAccount,
} from '../types';
import { AppNavbar } from './AppNavbar';
import { APPLE_EASE, SmoothBanner } from './MotionPrimitives';
import { ExamsPanel } from './proctor/ExamsPanel';
import { MonitorPanel } from './proctor/MonitorPanel';
import { SessionsPanel } from './proctor/SessionsPanel';
import { StudentsPanel } from './proctor/StudentsPanel';
import { TeachersPanel } from './proctor/TeachersPanel';

interface ProctorDashboardProps {
  user: User | null;
  staffRole: StaffRole;
  schoolAdminProfile: SchoolAdminAccount | null;
  teacherProfile: TeacherAccount | null;
  onLogout: () => Promise<void>;
  onBackToStudent: () => void;
}

type ProctorTab = 'monitor' | 'sessions' | 'students' | 'exams' | 'teachers';

const ALL_PROCTOR_TABS: Array<{
  id: ProctorTab;
  label: string;
  shortLabel: string;
  adminOnly?: boolean;
}> = [
  { id: 'monitor', label: 'Monitoring', shortLabel: 'Monitoring' },
  { id: 'sessions', label: 'Sesi Ujian', shortLabel: 'Sesi' },
  { id: 'exams', label: 'Bank Soal & Mapel', shortLabel: 'Soal' },
  { id: 'students', label: 'Data Siswa', shortLabel: 'Siswa' },
  { id: 'teachers', label: 'Akun Guru & TU', shortLabel: 'Akun', adminOnly: true },
];

export const ProctorDashboard: React.FC<ProctorDashboardProps> = ({
  user,
  staffRole,
  schoolAdminProfile,
  teacherProfile,
  onLogout,
  onBackToStudent,
}) => {
  const [loginMode, setLoginMode] = useState<'staff' | 'developer'>('staff');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<ProctorTab>('monitor');
  const [selectedExamForBank, setSelectedExamForBank] = useState<string | undefined>(undefined);
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedNotice, setSeedNotice] = useState<string | null>(null);

  const isDeveloper = staffRole === 'developer';
  const isAdmin = staffRole === 'developer' || staffRole === 'school_admin';
  const isStaff = isAdmin || staffRole === 'teacher';

  const visibleTabs = ALL_PROCTOR_TABS.filter((tab) => !tab.adminOnly || isAdmin).map(
    (tab) =>
      tab.id === 'teachers' && !isDeveloper
        ? { ...tab, label: 'Akun Guru', shortLabel: 'Guru' }
        : tab
  );

  useEffect(() => {
    if (!isAdmin && activeTab === 'teachers') {
      setActiveTab('monitor');
    }
  }, [isAdmin, activeTab]);

  const fetchOverview = useCallback(async () => {
    if (!user || !isStaff) return;
    setLoadError(null);
    try {
      const data = await loadAdminOverviewOnce(staffRole);
      setOverview(data);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat data pengawas dari server.'
      );
    }
  }, [isStaff, staffRole, user]);

  useEffect(() => {
    if (!user || !isStaff) return;
    let active = true;
    setLoadingOverview(true);
    fetchOverview().finally(() => {
      if (active) setLoadingOverview(false);
    });

    return () => {
      active = false;
    };
  }, [fetchOverview, isStaff, user]);

  useEffect(() => {
    if (!user || !isStaff || activeTab !== 'monitor') return;
    const unsubAttempts = subscribeAttemptsRealtime((rows) => {
      setOverview((prev) => (prev ? { ...prev, attempts: rows } : prev));
    }, staffRole);
    return () => {
      unsubAttempts();
    };
  }, [activeTab, isStaff, staffRole, user]);

  const handlePurgeDummyData = async () => {
    if (!isDeveloper || seedBusy) return;
    setSeedBusy(true);
    setLoadError(null);
    setSeedNotice(null);
    try {
      const res = await developerPurgeSeedData();
      await fetchOverview();
      setSeedNotice(
        `Data dummy dibersihkan: ${res.deletedExams} mapel, ${res.deletedStudents} siswa, ${res.deletedSessions} sesi, dan ${res.deletedAttempts} riwayat ujian.`
      );
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal menghapus data dummy dari database.'
      );
    } finally {
      setSeedBusy(false);
    }
  };

  const handleLoadDummyData = async () => {
    if (!isDeveloper || seedBusy) return;
    setSeedBusy(true);
    setLoadError(null);
    setSeedNotice(null);
    try {
      const res = await developerSeedDemoData();
      await fetchOverview();
      setSeedNotice(
        `Data dummy demo dimuat khusus Developer (${res.addedExams} mapel, ${res.addedStudents} siswa, ${res.addedSessions} sesi). Data ini disembunyikan dari TU, Guru, dan Siswa.`
      );
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat data dummy demo.'
      );
    } finally {
      setSeedBusy(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setAuthError('Masukkan username dan password Admin TU atau Guru.');
      return;
    }
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(
        auth,
        teacherUsernameToEmail(cleanUser),
        password
      );
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAuthError(
          'Login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method).'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError('Username atau password salah.');
      } else {
        setAuthError('Gagal masuk. Periksa kembali username dan password Anda.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Jendela login Google ditutup sebelum selesai.');
      } else {
        setAuthError('Gagal masuk dengan akun Google. Silakan coba lagi.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const backToStudentButton = (
    <motion.button
      type="button"
      onClick={onBackToStudent}
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.97 }}
      transition={{ duration: 0.16, ease: APPLE_EASE }}
      className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] rounded-full transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      <span>Portal Siswa</span>
    </motion.button>
  );

  // Treat unauthenticated or anonymous student sessions as needing staff login
  if (!user || user.isAnonymous) {
    return (
      <div className="min-h-screen bg-[#FBFBFD] text-[#0B1320] flex flex-col">
        <AppNavbar onBrandClick={onBackToStudent} rightSlot={backToStudentButton} />

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.4, ease: APPLE_EASE }}
            className="max-w-sm w-full bg-white border border-black/[0.06] rounded-[28px] p-6 sm:p-7 space-y-5 shadow-[0_24px_60px_rgba(11,19,32,0.08)]"
          >
            <div className="text-center space-y-2">
              <img
                src="/assets/aistudio/SMP_Logo__Tanpa_Kompres__a32fc1aa.png"
                alt="Logo SMP Modern NU Plemahan Kediri"
                className="w-14 h-14 object-contain mx-auto"
              />
              <h1 className="text-xl font-bold text-[#0B1320] font-display tracking-tight">
                Panel Admin TU &amp; Guru
              </h1>
            </div>

            <LayoutGroup id="proctorLoginMode">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-full text-xs font-semibold">
                {(
                  [
                    { id: 'staff', label: 'Admin TU / Guru' },
                    { id: 'developer', label: 'Developer' },
                  ] as const
                ).map((modeTab) => {
                  const active = loginMode === modeTab.id;
                  return (
                    <button
                      key={modeTab.id}
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setLoginMode(modeTab.id);
                      }}
                      className={`relative py-2 rounded-full cursor-pointer transition-colors ${
                        active ? 'text-[#0B1320]' : 'text-[#64748B] hover:text-[#0B1320]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="proctorLoginModePill"
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                          className="absolute inset-0 bg-white rounded-full shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{modeTab.label}</span>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>

            <SmoothBanner
              show={Boolean(authError)}
              variant="error"
              onDismiss={() => setAuthError(null)}
              className="text-xs text-left p-3"
            >
              {authError}
            </SmoothBanner>

            <AnimatePresence mode="wait" initial={false}>
              {loginMode === 'staff' ? (
                <motion.form
                  key="staff-login-form"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: APPLE_EASE }}
                  onSubmit={handleStaffLogin}
                  className="space-y-3.5"
                >
                  <div>
                    <label
                      htmlFor="staff-username"
                      className="block text-xs font-semibold text-[#0B1320] mb-1"
                    >
                      Username (TU / Guru)
                    </label>
                    <input
                      id="staff-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="tu-01 atau guru-budi01"
                      autoComplete="username"
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] transition-all"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="staff-password"
                      className="block text-xs font-semibold text-[#0B1320] mb-1"
                    >
                      Password
                    </label>
                    <input
                      id="staff-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] transition-all"
                    />
                  </div>
                  <motion.button
                    type="submit"
                    disabled={signingIn}
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ duration: 0.16, ease: APPLE_EASE }}
                    className="w-full px-5 py-3 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-slate-300 rounded-full transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-[0_8px_20px_rgba(0,107,255,0.2)]"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{signingIn ? 'Memeriksa...' : 'Masuk Portal Staf'}</span>
                  </motion.button>
                  <p className="text-[11px] text-center text-[#64748B]">
                    Petugas TU &amp; Guru masuk memakai username dan password tanpa akun Google.
                  </p>
                </motion.form>
              ) : (
                <motion.div
                  key="dev-login-form"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: APPLE_EASE }}
                  className="space-y-4 text-center"
                >
                  <p className="text-xs text-[#64748B]">
                    Khusus pengembang sistem untuk setup awal dan pembuatan akun Admin TU sekolah.
                  </p>
                  <motion.button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={signingIn}
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ duration: 0.16, ease: APPLE_EASE }}
                    className="w-full px-5 py-3 text-sm font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] disabled:bg-slate-300 rounded-full transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-[0_8px_20px_rgba(11,19,32,0.16)]"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{signingIn ? 'Menghubungkan...' : 'Masuk Developer (Google)'}</span>
                  </motion.button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </main>
      </div>
    );
  }

  if (!isStaff) {
    return (
      <div className="min-h-screen bg-[#FBFBFD] text-[#0B1320] flex flex-col">
        <AppNavbar onBrandClick={onBackToStudent} rightSlot={backToStudentButton} />

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.4, ease: APPLE_EASE }}
            className="max-w-sm w-full bg-white border border-black/[0.06] rounded-[28px] p-6 sm:p-7 space-y-5 text-center shadow-[0_24px_60px_rgba(11,19,32,0.08)]"
          >
            <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-bold text-[#0B1320] font-display">
                Akses Staf Diperlukan
              </h1>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Akun yang sedang masuk tidak memiliki akses Admin TU, Guru, atau Developer aktif.
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onLogout}
                className="flex-1 px-4 py-2.5 text-xs font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full cursor-pointer transition-colors"
              >
                Ganti Akun
              </button>
              <button
                type="button"
                onClick={onBackToStudent}
                className="flex-1 px-4 py-2.5 text-xs font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] hover:bg-[#F8FAFC] rounded-full cursor-pointer transition-colors"
              >
                Portal Siswa
              </button>
            </div>
          </motion.div>
        </main>
      </div>
    );
  }

  const roleBadgeText = isDeveloper
    ? 'Developer'
    : staffRole === 'school_admin'
    ? `Admin TU · ${schoolAdminProfile?.displayName || 'Sekolah'}`
    : `Guru · ${teacherProfile?.displayName || 'Pengampu'}`;

  return (
    <div className="min-h-screen bg-[#FBFBFD] text-[#0B1320] flex flex-col">
      <AppNavbar
        onBrandClick={onBackToStudent}
        centerSlot={
          <LayoutGroup id="proctorDesktopNav">
            <nav className="hidden lg:flex items-center gap-5 xl:gap-6 text-sm font-medium">
              {visibleTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-[#006BFF] font-semibold'
                        : 'text-[#475569] hover:text-[#0B1320]'
                    }`}
                  >
                    {tab.label}
                    {isActive && (
                      <motion.span
                        layoutId="proctorTabIndicator"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-x-0 bottom-0 h-0.5 bg-[#006BFF] rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </LayoutGroup>
        }
        rightSlot={
          <>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF4FF] text-[#006BFF] text-xs font-semibold whitespace-nowrap max-w-[200px] truncate">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{roleBadgeText}</span>
            </span>
            {backToStudentButton}
            <button
              type="button"
              onClick={onLogout}
              title="Keluar"
              aria-label="Keluar"
              className="p-2 text-[#64748B] hover:text-red-700 hover:bg-red-50 rounded-full cursor-pointer transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </>
        }
        mobileSubBarClassName="lg:hidden"
        mobileSubBar={
          <nav
            className={`grid gap-1 text-[11px] sm:text-xs font-semibold ${
              visibleTabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
            }`}
          >
            {visibleTabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1.5 px-1 sm:px-2 rounded-full transition-colors whitespace-nowrap truncate text-center cursor-pointer ${
                    isActive
                      ? 'bg-[#0B1320] text-white'
                      : 'text-[#475569] hover:text-[#0B1320]'
                  }`}
                >
                  {tab.shortLabel}
                </button>
              );
            })}
          </nav>
        }
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        <SmoothBanner
          show={Boolean(loadError)}
          variant="error"
          onDismiss={() => setLoadError(null)}
          className="mb-5"
        >
          {loadError}
        </SmoothBanner>

        <SmoothBanner
          show={Boolean(seedNotice)}
          variant="success"
          onDismiss={() => setSeedNotice(null)}
          className="mb-5"
        >
          {seedNotice}
        </SmoothBanner>

        {isDeveloper && overview && (() => {
          const seedStudentsCount = overview.students.filter((s) => SEED_STUDENT_IDS.has(s.id)).length;
          const seedExamsCount = overview.exams.filter((e) => SEED_EXAM_IDS.has(e.id)).length;
          const seedSessionsCount = overview.sessions.filter((s) => SEED_SESSION_IDS.has(s.id)).length;
          const hasSeedData =
            seedStudentsCount > 0 || seedExamsCount > 0 || seedSessionsCount > 0;

          return (
            <div className="mb-5 rounded-[22px] border border-black/[0.06] bg-white px-4 py-3.5 shadow-[0_6px_20px_rgba(11,19,32,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[#EEF4FF] text-[#006BFF] flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div className="min-w-0 text-xs">
                  <p className="font-bold text-[#0B1320]">
                    {hasSeedData
                      ? 'Data Dummy Masih Tersimpan di Database (Khusus Developer)'
                      : 'Database Bersih dari Data Dummy'}
                  </p>
                  <p className="text-[#64748B] mt-0.5">
                    {hasSeedData
                      ? `${seedExamsCount} mapel, ${seedStudentsCount} siswa, dan ${seedSessionsCount} sesi contoh aktif untuk Developer. Admin TU, Guru, dan Siswa tidak melihat data ini.`
                      : 'Tidak ada data dummy di database. Semua akun hanya menampilkan data asli sekolah.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {hasSeedData ? (
                  <button
                    type="button"
                    onClick={() => void handlePurgeDummyData()}
                    disabled={seedBusy}
                    className="px-3.5 py-2 rounded-full text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{seedBusy ? 'Menghapus...' : 'Hapus Permanen Data Dummy'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleLoadDummyData()}
                    disabled={seedBusy}
                    className="px-3.5 py-2 rounded-full text-xs font-semibold text-[#006BFF] bg-[#EEF4FF] hover:bg-[#DCE8FF] border border-[#006BFF]/20 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{seedBusy ? 'Memuat...' : 'Muat Data Dummy Demo'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        <AnimatePresence mode="wait">
          {loadingOverview && !overview ? (
            <motion.div
              key="proctor-skeleton"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: APPLE_EASE }}
              className="space-y-5"
              aria-label="Memuat dasbor pengawas"
            >
              <div className="bg-white border border-black/[0.06] rounded-[24px] p-5 flex items-center justify-between gap-4 shadow-[0_10px_30px_rgba(11,19,32,0.03)]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#EEF4FF] flex items-center justify-center shrink-0">
                    <motion.span
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
                      className="w-4 h-4 rounded-full border-2 border-[#006BFF]/20 border-t-[#006BFF] block"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0B1320] font-display truncate">
                      Memuat Dasbor Admin TU &amp; Guru
                    </p>
                    <p className="text-xs text-[#64748B] truncate">
                      Menyiapkan sesi ujian, bank soal, dan data peserta...
                    </p>
                  </div>
                </div>
                <div className="hidden sm:block w-36 h-1.5 rounded-full bg-[#E5EAF0] overflow-hidden shrink-0">
                  <motion.div
                    className="h-full w-16 rounded-full bg-gradient-to-r from-[#006BFF] to-[#059669]"
                    animate={{ x: ['-100%', '240%'] }}
                    transition={{ duration: 1.25, repeat: Infinity, ease: APPLE_EASE }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="bg-white border border-black/[0.06] rounded-2xl p-4 sm:p-5 space-y-3"
                  >
                    <div className="h-3 w-20 rounded-full portal-shimmer" />
                    <div className="h-7 w-16 rounded-xl portal-shimmer" />
                  </div>
                ))}
              </div>

              <div className="bg-white border border-black/[0.06] rounded-[24px] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="h-9 w-48 rounded-xl portal-shimmer" />
                  <div className="h-9 w-32 rounded-xl portal-shimmer" />
                </div>
                <div className="space-y-2.5 pt-2">
                  {[0, 1, 2, 3].map((row) => (
                    <div
                      key={row}
                      className="h-12 w-full rounded-xl portal-shimmer"
                    />
                  ))}
                </div>
              </div>
            </motion.div>
          ) : overview ? (
            <motion.div
              key={`proctor-${activeTab}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24, ease: APPLE_EASE }}
            >
              {activeTab === 'monitor' && (
                <MonitorPanel
                  exams={overview.exams}
                  attempts={overview.attempts}
                  onRefresh={fetchOverview}
                />
              )}
              {activeTab === 'sessions' && (
                <SessionsPanel
                  sessions={overview.sessions}
                  exams={overview.exams}
                  onRefresh={fetchOverview}
                  onOpenExamInBank={(examId) => {
                    setSelectedExamForBank(examId);
                    setActiveTab('exams');
                  }}
                />
              )}
              {activeTab === 'students' && (
                <StudentsPanel
                  students={overview.students}
                  readOnly={!isAdmin}
                  onRefresh={fetchOverview}
                />
              )}
              {activeTab === 'exams' && (
                <ExamsPanel
                  exams={overview.exams}
                  sessions={overview.sessions}
                  initialSelectedId={selectedExamForBank}
                  onRefresh={fetchOverview}
                />
              )}
              {activeTab === 'teachers' && isAdmin && (
                <TeachersPanel
                  isDeveloper={isDeveloper}
                  schoolAdmins={overview.schoolAdmins}
                  teachers={overview.teachers}
                  onRefresh={fetchOverview}
                />
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </main>
    </div>
  );
};
