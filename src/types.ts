export type AttemptStatus = 'BELUM_MULAI' | 'SEDANG_UJIAN' | 'TERKUNCI' | 'SELESAI';

export type QuestionType = 'PG' | 'ESAI';

export type GradingStatus = 'OTOMATIS' | 'MENUNGGU_KOREKSI' | 'SELESAI_DIKOREKSI';

export type ViolationType =
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'EXIT_FULLSCREEN'
  | 'SHORTCUT_BLOCKED'
  | 'CONTEXT_MENU';

export interface ViolationLog {
  id: string;
  timestamp: string;
  type: ViolationType;
  detail: string;
}

export type StaffRole = 'none' | 'teacher' | 'school_admin' | 'developer';

export interface SchoolAdminAccount {
  uid: string;
  username: string;
  displayName: string;
  roleLabel: string;
  generatedPassword: string;
  active: boolean;
  createdAt: string | null;
}

export interface TeacherAccount {
  uid: string;
  username: string;
  displayName: string;
  subject: string;
  generatedPassword: string;
  active: boolean;
  createdAt: string | null;
}

export interface Student {
  id: string;
  nisn: string;
  nama: string;
  kelas: string;
  ruang: string;
  jenisKelamin: 'L' | 'P';
  kodeUnik?: string;
  pin: string;
}

export type StudentPublic = Omit<Student, 'pin' | 'kodeUnik'>;

export interface QuestionPublic {
  id: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  imageUrl?: string;
  points: number;
}

export interface QuestionAdmin extends QuestionPublic {
  correctIndex: number;
  essayRubric?: string;
}

export interface ParsedQuestionDraft {
  type: QuestionType;
  prompt: string;
  options: string[];
  correctIndex: number;
  essayRubric: string;
  points: number;
  imageUrl?: string;
}

export interface ParsedStudentDraft {
  nisn: string;
  nama: string;
  kelas: string;
  ruang: string;
  jenisKelamin: 'L' | 'P';
  kodeUnik?: string;
}

export interface ParsedTeacherDraft {
  displayName: string;
  subject: string;
}

export interface SessionRoomAllocation {
  room: string;
  classes: string[];
  studentCount: number;
}

export interface ExamSession {
  id: string;
  examName?: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  room: string;
  roomPlan?: SessionRoomAllocation[];
  gradeLevel?: 'VII' | 'VIII' | 'IX' | 'SEMUA';
  notes?: string;
  active: boolean;
}

export interface ExamPublic {
  id: string;
  title: string;
  subject: string;
  subjectCode?: string;
  gradeLevel: 'VII' | 'VIII' | 'IX' | 'SEMUA';
  sessionId?: string;
  sessionName?: string;
  sessionDate?: string;
  startTime?: string;
  endTime?: string;
  room?: string;
  durationMinutes: number;
  maxViolations: number;
  showScoreToStudent: boolean;
  active: boolean;
  questionCount: number;
}

export interface ExamAdmin extends ExamPublic {
  token: string;
  questions: QuestionAdmin[];
}

export interface EssayGradeEntry {
  score: number;
  feedback?: string;
}

export interface ExamAttempt {
  id: string;
  studentId: string;
  nisn: string;
  examId: string;
  status: AttemptStatus;
  answers: Record<string, number | string>;
  flagged: string[];
  essayScores: Record<string, EssayGradeEntry>;
  gradingStatus: GradingStatus;
  tabViolations: number;
  maxViolations: number;
  violationLogs: ViolationLog[];
  startedAt: string | null;
  submittedAt: string | null;
  score: number | null;
  correctCount: number | null;
  totalQuestions: number;
}

export interface StudentExamPayload {
  student: StudentPublic;
  exam: ExamPublic;
  questions: QuestionPublic[];
  attempt: ExamAttempt;
  remainingSeconds: number;
}

export interface MonitorAttemptRow {
  attempt: ExamAttempt;
  student: StudentPublic;
  examTitle: string;
  examSubject: string;
  hasEssay: boolean;
}

export interface AdminOverviewPayload {
  students: Student[];
  exams: ExamAdmin[];
  sessions: ExamSession[];
  attempts: MonitorAttemptRow[];
  teachers: TeacherAccount[];
  schoolAdmins: SchoolAdminAccount[];
}
