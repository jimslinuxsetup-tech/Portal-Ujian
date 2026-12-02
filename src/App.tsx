import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ExamPrecheckView } from './components/ExamPrecheckView';
import { ExamSubmittedView } from './components/ExamSubmittedView';
import { ExamWorkspace } from './components/ExamWorkspace';
import { ProctorDashboard } from './components/ProctorDashboard';
import { StudentLoginView } from './components/StudentLoginView';
import { auth } from './firebase';
import {
  ensureSeedDataIfEmpty,
  resolveUserStaffStatus,
  startStudentExamAttempt,
} from './services/examFirestore';
import type {
  ExamAttempt,
  SchoolAdminAccount,
  StaffRole,
  StudentExamPayload,
  TeacherAccount,
} from './types';

type AppView =
  | 'student_login'
  | 'student_precheck'
  | 'student_exam'
  | 'student_submitted'
  | 'proctor';

const APPLE_EASE = [0.22, 1, 0.36, 1] as const;

export default function App() {
  const [view, setView] = useState<AppView>('student_login');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [staffRole, setStaffRole] = useState<StaffRole>('none');
  const [schoolAdminProfile, setSchoolAdminProfile] = useState<SchoolAdminAccount | null>(null);
  const [teacherProfile, setTeacherProfile] = useState<TeacherAccount | null>(null);
  const [seedDone, setSeedDone] = useState(false);

  const [studentPayload, setStudentPayload] = useState<StudentExamPayload | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        const staff = await resolveUserStaffStatus(nextUser);
        setStaffRole(staff.role);
        setSchoolAdminProfile(staff.schoolAdmin);
        setTeacherProfile(staff.teacher);
        if (staff.role === 'developer') {
          try {
            await ensureSeedDataIfEmpty();
          } catch {
            // Handled downstream if rules reject
          } finally {
            setSeedDone(true);
          }
        } else {
          setSeedDone(true);
        }
      } else {
        setStaffRole('none');
        setSchoolAdminProfile(null);
        setTeacherProfile(null);
        setStudentPayload(null);
        setView((prev) => (prev === 'proctor' ? 'proctor' : 'student_login'));
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const handleStudentLoginSuccess = (payload: StudentExamPayload) => {
    setStudentPayload(payload);
    if (payload.attempt.status === 'SELESAI') {
      setView('student_submitted');
    } else if (payload.attempt.status === 'TERKUNCI') {
      setView('student_exam');
    } else {
      setView('student_precheck');
    }
  };

  const handleStartExam = async () => {
    if (!user || !studentPayload) return;
    const res = await startStudentExamAttempt(
      user.uid,
      studentPayload.exam.id,
      studentPayload.exam.durationMinutes
    );
    setStudentPayload({
      ...studentPayload,
      attempt: res.attempt,
      remainingSeconds: res.remainingSeconds,
    });
    setView('student_exam');
  };

  const handleExamSubmitted = (updatedAttempt: ExamAttempt) => {
    setStudentPayload((prev) => (prev ? { ...prev, attempt: updatedAttempt } : null));
    setView('student_submitted');
  };

  const handleStudentExit = () => {
    setStudentPayload(null);
    setView('student_login');
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setStudentPayload(null);
    setView('student_login');
  };

  const handleSeedCompleted = useCallback(() => {
    setSeedDone(true);
  }, []);

  const handleBackToStudent = useCallback(() => {
    setView('student_login');
  }, []);

  const isStaff =
    staffRole === 'developer' ||
    staffRole === 'school_admin' ||
    staffRole === 'teacher';

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        {!authReady ? (
          <motion.div
            key="boot-loader"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.97, filter: 'blur(6px)' }}
            transition={{ duration: 0.32, ease: APPLE_EASE }}
            className="min-h-screen bg-[#FBFBFD] relative overflow-hidden flex flex-col items-center justify-center p-6 text-[#476788]"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_65%_50%_at_50%_40%,rgba(0,107,255,0.08),transparent_70%),radial-gradient(ellipse_55%_45%_at_65%_65%,rgba(5,150,105,0.07),transparent_70%)]"
            />

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.45, ease: APPLE_EASE }}
              className="relative z-10 flex flex-col items-center text-center"
            >
              <div className="relative w-24 h-24 flex items-center justify-center">
                <motion.div
                  aria-hidden="true"
                  animate={{ rotate: 360 }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
                  className="absolute inset-0 rounded-full p-[2.5px]"
                  style={{
                    background:
                      'conic-gradient(from 0deg, transparent 0deg, rgba(0,107,255,0.12) 160deg, #006BFF 270deg, #059669 345deg, transparent 360deg)',
                    WebkitMask:
                      'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    WebkitMaskComposite: 'xor',
                    maskComposite: 'exclude',
                  }}
                />
                <div className="w-[82px] h-[82px] rounded-full bg-white border border-black/[0.05] shadow-[0_14px_34px_rgba(11,19,32,0.08)] flex items-center justify-center">
                  <motion.img
                    src="/assets/aistudio/SMP_Logo__Tanpa_Kompres__a32fc1aa.png"
                    alt="Logo SMP Modern NU Plemahan Kediri"
                    className="w-12 h-12 object-contain"
                    animate={{ scale: [1, 1.04, 1] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                  />
                </div>
              </div>

              <motion.p
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.1, ease: APPLE_EASE }}
                className="mt-5 text-base sm:text-lg font-bold text-[#0B1320] font-display tracking-tight"
              >
                SMP Modern NU Plemahan
              </motion.p>
              <motion.p
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.16, ease: APPLE_EASE }}
                className="text-xs sm:text-sm text-[#64748B] mt-1"
              >
                Menyiapkan portal ujian...
              </motion.p>

              <div className="mt-5 w-44 h-1 rounded-full bg-[#E5EAF0] overflow-hidden">
                <motion.div
                  aria-hidden="true"
                  className="h-full w-20 rounded-full bg-gradient-to-r from-[#006BFF] to-[#059669]"
                  animate={{ x: ['-100%', '240%'] }}
                  transition={{ duration: 1.35, repeat: Infinity, ease: APPLE_EASE }}
                />
              </div>
            </motion.div>
          </motion.div>
        ) : view === 'proctor' ? (
          <motion.div
            key="proctor"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: APPLE_EASE }}
          >
            <ProctorDashboard
              user={user}
              staffRole={staffRole}
              schoolAdminProfile={schoolAdminProfile}
              teacherProfile={teacherProfile}
              seedReady={seedDone}
              onSeedCompleted={handleSeedCompleted}
              onLogout={handleSignOut}
              onBackToStudent={handleBackToStudent}
            />
          </motion.div>
        ) : view === 'student_precheck' && studentPayload && user ? (
          <motion.div
            key="student_precheck"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: APPLE_EASE }}
          >
            <ExamPrecheckView
              payload={studentPayload}
              onStartExam={handleStartExam}
              onLogout={handleStudentExit}
            />
          </motion.div>
        ) : view === 'student_exam' && user && studentPayload ? (
          <motion.div
            key="student_exam"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: APPLE_EASE }}
          >
            <ExamWorkspace
              uid={user.uid}
              initialPayload={studentPayload}
              onSubmitted={handleExamSubmitted}
              onExit={handleStudentExit}
            />
          </motion.div>
        ) : view === 'student_submitted' && studentPayload ? (
          <motion.div
            key="student_submitted"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: APPLE_EASE }}
          >
            <ExamSubmittedView
              student={studentPayload.student}
              exam={studentPayload.exam}
              attempt={studentPayload.attempt}
              onBackToLogin={handleStudentExit}
            />
          </motion.div>
        ) : (
          <motion.div
            key="student_login"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: APPLE_EASE }}
          >
            <StudentLoginView
              user={user}
              isAdmin={isStaff}
              seedReady={seedDone}
              onSuccess={handleStudentLoginSuccess}
              onOpenProctor={() => setView('proctor')}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
