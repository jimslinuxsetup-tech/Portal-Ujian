import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  provisionTeacherAuthAccount,
  sha256Hex,
} from '../firebase';
import type {
  AdminOverviewPayload,
  EssayGradeEntry,
  ExamAdmin,
  ExamAttempt,
  ExamPublic,
  ExamSession,
  GradingStatus,
  MonitorAttemptRow,
  ParsedQuestionDraft,
  QuestionAdmin,
  QuestionPublic,
  QuestionType,
  SchoolAdminAccount,
  StaffRole,
  Student,
  StudentExamPayload,
  StudentPublic,
  TeacherAccount,
  ViolationType,
} from '../types';
import {
  KURIKULUM_MERDEKA_SMP_SUBJECTS,
  SESSION_PRESETS,
} from '../constants/kurikulumMerdeka';

export const ADMIN_BOOTSTRAP_EMAIL = 'jimslinuxsetup@gmail.com';
export const ADMIN_BOOTSTRAP_EMAILS = [
  'achmadjimly@gmail.com',
  'jimslinuxsetup@gmail.com',
];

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

function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function generateTokenCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 6; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function extractGradePrefix(kelas: string): string {
  const upper = kelas.trim().toUpperCase();
  if (upper.startsWith('IX') || upper.startsWith('9')) return 'IX';
  if (upper.startsWith('VIII') || upper.startsWith('8')) return 'VIII';
  if (upper.startsWith('VII') || upper.startsWith('7')) return 'VII';
  return upper;
}

const MEMORABLE_WORDS_ID = [
  'Bintang',
  'Cahaya',
  'Cerdas',
  'Damai',
  'Fajar',
  'Harapan',
  'Ilmu',
  'Jujur',
  'Karya',
  'Lentera',
  'Mandiri',
  'Mulia',
  'Pelita',
  'Pintar',
  'Prestasi',
  'Rajin',
  'Sahabat',
  'Santun',
  'Semangat',
  'Sukses',
  'Tekun',
  'Unggul',
];

const CLEAR_TWO_DIGITS = [
  '23', '24', '25', '26', '27', '28', '29',
  '32', '34', '35', '36', '37', '38', '39',
  '42', '43', '45', '46', '47', '48', '49',
  '52', '53', '54', '56', '57', '58', '59',
  '62', '63', '64', '65', '67', '68', '69',
  '72', '73', '74', '75', '76', '78', '79',
  '82', '83', '84', '85', '86', '87', '89',
  '92', '93', '94', '95', '96', '97', '98',
];

const STAFF_TITLE_TOKENS = new Set([
  'pak', 'bu', 'bapak', 'ibu', 'ust', 'ustadz', 'ustadzah',
  'drs', 'dra', 'ir', 'h', 'hj', 'kh', 'prof', 'dr',
  'spd', 'mpd', 'sag', 'skom', 'ssi', 'se', 'sh', 'mm', 'mag',
  'staf', 'petugas', 'guru', 'pengampu', 'admin', 'tu',
]);

function pickCryptoItem<T>(list: readonly T[]): T {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return list[arr[0] % list.length];
}

function compactClassForCode(kelas?: string): string {
  const raw = (kelas || '').trim().toUpperCase();
  if (!raw) return 'SMP';
  const match = raw.match(/^(IX|VIII|VII|9|8|7)[\s\-]*([A-Z0-9]{1,2})?/);
  if (match) {
    const gradeMap: Record<string, string> = {
      IX: '9',
      '9': '9',
      VIII: '8',
      '8': '8',
      VII: '7',
      '7': '7',
    };
    const gradeNum = gradeMap[match[1]] || match[1];
    const sec = (match[2] || '').replace(/[^A-Z0-9]/g, '');
    return `${gradeNum}${sec}`.slice(0, 4);
  }
  const clean = raw.replace(/[^A-Z0-9]/g, '').slice(0, 4);
  return clean || 'SMP';
}

function extractNameSlug(rawName?: string, maxLen = 8): string {
  if (!rawName) return '';
  const tokens = rawName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  const meaningful = tokens.filter((t) => !STAFF_TITLE_TOKENS.has(t));
  const candidates = meaningful.length > 0 ? meaningful : tokens;
  const preferred = candidates.find((t) => t.length >= 3) || candidates[0] || '';
  return preferred.slice(0, maxLen);
}

export function generateStudentUniqueCode(kelas?: string, nama?: string): string {
  const nameWord = extractNameSlug(nama, 6).toUpperCase();
  const baseWord =
    nameWord.length >= 3
      ? nameWord
      : pickCryptoItem(MEMORABLE_WORDS_ID).toUpperCase().slice(0, 6);
  const classTag = compactClassForCode(kelas);
  const numTag = pickCryptoItem(CLEAR_TWO_DIGITS);
  return `${baseWord}${classTag}${numTag}`.slice(0, 16);
}

function generateStaffCredentials(
  prefix: 'guru' | 'tu',
  sequenceNum: number,
  displayName?: string,
  attemptOffset = 0
): {
  username: string;
  password: string;
} {
  const numStr = String(sequenceNum).padStart(2, '0');
  const slug = extractNameSlug(displayName, 10);
  const base = slug.length >= 3 ? `${prefix}-${slug}${numStr}` : `${prefix}-${numStr}`;
  const username = (attemptOffset > 0 ? `${base}-${attemptOffset + 1}` : base).slice(0, 36);
  const word = pickCryptoItem(MEMORABLE_WORDS_ID);
  const digits = pickCryptoItem(CLEAR_TWO_DIGITS);
  return {
    username,
    password: `${word}${digits}`,
  };
}

function mapSchoolAdminDoc(data: Record<string, unknown>, fallbackUid: string): SchoolAdminAccount {
  return {
    uid: String(data.uid ?? fallbackUid),
    username: String(data.username ?? ''),
    displayName: String(data.displayName ?? ''),
    roleLabel: String(data.roleLabel ?? ''),
    generatedPassword: String(data.generatedPassword ?? ''),
    active: Boolean(data.active),
    createdAt: tsToIso(data.createdAt),
  };
}

function mapTeacherDoc(data: Record<string, unknown>, fallbackUid: string): TeacherAccount {
  return {
    uid: String(data.uid ?? fallbackUid),
    username: String(data.username ?? ''),
    displayName: String(data.displayName ?? ''),
    subject: String(data.subject ?? ''),
    generatedPassword: String(data.generatedPassword ?? ''),
    active: Boolean(data.active),
    createdAt: tsToIso(data.createdAt),
  };
}

export async function resolveUserStaffStatus(
  user: User | null
): Promise<{
  role: StaffRole;
  schoolAdmin: SchoolAdminAccount | null;
  teacher: TeacherAccount | null;
}> {
  if (!user) return { role: 'none', schoolAdmin: null, teacher: null };

  if (user.emailVerified) {
    if (user.email && ADMIN_BOOTSTRAP_EMAILS.includes(user.email)) {
      return { role: 'developer', schoolAdmin: null, teacher: null };
    }
    try {
      const snap = await getDoc(doc(db, 'admins', user.uid));
      if (snap.exists()) {
        return { role: 'developer', schoolAdmin: null, teacher: null };
      }
    } catch {
      // continue to schoolAdmin / teacher check
    }
  }

  if (!user.isAnonymous) {
    try {
      const schoolAdminSnap = await getDoc(doc(db, 'schoolAdmins', user.uid));
      if (schoolAdminSnap.exists() && schoolAdminSnap.data().active === true) {
        return {
          role: 'school_admin',
          schoolAdmin: mapSchoolAdminDoc(schoolAdminSnap.data(), user.uid),
          teacher: null,
        };
      }
    } catch {
      // not a school admin
    }

    try {
      const teacherSnap = await getDoc(doc(db, 'teachers', user.uid));
      if (teacherSnap.exists() && teacherSnap.data().active === true) {
        return {
          role: 'teacher',
          schoolAdmin: null,
          teacher: mapTeacherDoc(teacherSnap.data(), user.uid),
        };
      }
    } catch {
      // not a teacher
    }
  }

  return { role: 'none', schoolAdmin: null, teacher: null };
}

export async function checkIsAdminUser(user: User | null): Promise<boolean> {
  const status = await resolveUserStaffStatus(user);
  return status.role === 'developer' || status.role === 'school_admin';
}

export const SEED_STUDENT_IDS = new Set([
  'stu-01',
  'stu-02',
  'stu-03',
  'stu-04',
  'stu-05',
  'stu-06',
  'stu-07',
  'stu-08',
]);

const SEED_STUDENT_CODES = [
  'SMP9A01',
  'SMP9A02',
  'SMP9A03',
  'SMP9B01',
  'SMP9B02',
  'SMP9B03',
  'SMP8A01',
  'SMP7A01',
];

export const SEED_EXAM_IDS = new Set(['exam-mtk-9', 'exam-bin-9', 'exam-ipa-all']);
export const SEED_SESSION_IDS = new Set(['sesi-1', 'sesi-2']);

export async function developerSeedDemoData(): Promise<{
  addedStudents: number;
  addedSessions: number;
  addedExams: number;
}> {
  let existingStudentIds = new Set<string>();
  let existingSessionIds = new Set<string>();
  let existingExamIds = new Set<string>();

  try {
    const [stuSnap, sesSnap, examsSnap] = await Promise.all([
      getDocs(collection(db, 'students')),
      getDocs(collection(db, 'examSessions')),
      getDocs(collection(db, 'exams')),
    ]);
    existingStudentIds = new Set(stuSnap.docs.map((d) => d.id));
    existingSessionIds = new Set(sesSnap.docs.map((d) => d.id));
    existingExamIds = new Set(examsSnap.docs.map((d) => d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'exams');
  }

  let addedStudents = 0;
  let addedSessions = 0;
  let addedExams = 0;

  const seedStudents: Array<{ id: string } & Omit<Student, 'id' | 'kodeUnik'> & { kodeUnik: string }> = [
    { id: 'stu-01', nisn: '0094812001', nama: 'Ahmad Fauzan Pratama', kelas: 'IX A', ruang: 'Lab Komputer 1', jenisKelamin: 'L', kodeUnik: 'SMP9A01', pin: 'SMP9A01' },
    { id: 'stu-02', nisn: '0094812002', nama: 'Siti Rahmawati', kelas: 'IX A', ruang: 'Lab Komputer 1', jenisKelamin: 'P', kodeUnik: 'SMP9A02', pin: 'SMP9A02' },
    { id: 'stu-03', nisn: '0094812003', nama: 'Budi Santoso', kelas: 'IX A', ruang: 'Lab Komputer 1', jenisKelamin: 'L', kodeUnik: 'SMP9A03', pin: 'SMP9A03' },
    { id: 'stu-04', nisn: '0094812004', nama: 'Dewi Lestari', kelas: 'IX B', ruang: 'Lab Komputer 2', jenisKelamin: 'P', kodeUnik: 'SMP9B01', pin: 'SMP9B01' },
    { id: 'stu-05', nisn: '0094812005', nama: 'Rizky Ramadhan', kelas: 'IX B', ruang: 'Lab Komputer 2', jenisKelamin: 'L', kodeUnik: 'SMP9B02', pin: 'SMP9B02' },
    { id: 'stu-06', nisn: '0094812006', nama: 'Nadia Putri Aulia', kelas: 'IX B', ruang: 'Lab Komputer 2', jenisKelamin: 'P', kodeUnik: 'SMP9B03', pin: 'SMP9B03' },
    { id: 'stu-07', nisn: '0103724011', nama: 'Fajar Nugroho', kelas: 'VIII A', ruang: 'Lab Komputer 1', jenisKelamin: 'L', kodeUnik: 'SMP8A01', pin: 'SMP8A01' },
    { id: 'stu-08', nisn: '0115918022', nama: 'Intan Permata Sari', kelas: 'VII A', ruang: 'Lab Komputer 2', jenisKelamin: 'P', kodeUnik: 'SMP7A01', pin: 'SMP7A01' },
  ];

  const metaBatch = writeBatch(db);
  let metaOps = 0;

  for (const s of seedStudents) {
    if (existingStudentIds.has(s.id)) continue;
    const lookupHash = await sha256Hex(s.kodeUnik.toUpperCase());
    metaBatch.set(doc(db, 'students', s.id), {
      id: s.id,
      nisn: s.nisn,
      nama: s.nama,
      kelas: s.kelas,
      ruang: s.ruang,
      jenisKelamin: s.jenisKelamin,
      kodeUnik: s.kodeUnik,
      pin: s.pin,
      lookupHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    metaBatch.set(doc(db, 'studentLookup', lookupHash), {
      studentId: s.id,
      nisn: s.nisn,
      nama: s.nama,
      kelas: s.kelas,
      ruang: s.ruang,
      jenisKelamin: s.jenisKelamin,
    });
    addedStudents++;
    metaOps += 2;
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  SESSION_PRESETS.slice(0, 2).forEach((preset, idx) => {
    const sid = `sesi-${idx + 1}`;
    if (existingSessionIds.has(sid)) return;
    metaBatch.set(doc(db, 'examSessions', sid), {
      id: sid,
      name: preset.name,
      date: todayStr,
      startTime: preset.startTime,
      endTime: preset.endTime,
      room: preset.room,
      notes: preset.notes,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addedSessions++;
    metaOps++;
  });

  if (metaOps > 0) {
    try {
      await metaBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'seed-meta');
    }
  }

  const seedExams: Array<{
    id: string;
    title: string;
    subject: string;
    gradeLevel: 'VII' | 'VIII' | 'IX' | 'SEMUA';
    durationMinutes: number;
    maxViolations: number;
    showScoreToStudent: boolean;
    token: string;
    questions: QuestionAdmin[];
  }> = [
    {
      id: 'exam-mtk-9',
      title: 'Ujian Sekolah Matematika',
      subject: 'Matematika',
      gradeLevel: 'IX',
      durationMinutes: 45,
      maxViolations: 3,
      showScoreToStudent: true,
      token: 'MTK2026',
      questions: [
        { id: 'mtk-q1', type: 'PG', prompt: 'Hasil dari (-12) + 20 × 4 - (-6) : 3 adalah ....', options: ['70', '66', '34', '-26'], correctIndex: 0, points: 10 },
        { id: 'mtk-q2', type: 'PG', prompt: 'Sebuah persegi panjang memiliki panjang (3x + 2) cm dan lebar (x + 4) cm. Jika kelilingnya 52 cm, maka luas persegi panjang tersebut adalah ....', options: ['144 cm²', '153 cm²', '160 cm²', '180 cm²'], correctIndex: 1, points: 10 },
        { id: 'mtk-q3', type: 'PG', prompt: 'Perbandingan uang Andi dan Budi adalah 3 : 5. Jika selisih uang mereka Rp24.000,00, maka jumlah uang keduanya adalah ....', options: ['Rp72.000,00', 'Rp84.000,00', 'Rp96.000,00', 'Rp120.000,00'], correctIndex: 2, points: 10 },
        { id: 'mtk-q4', type: 'PG', prompt: 'Sebuah tangga panjangnya 13 m disandarkan pada dinding vertikal. Jika jarak ujung bawah tangga ke dinding 5 m, tinggi dinding yang dicapai tangga adalah ....', options: ['8 meter', '10 meter', '12 meter', '14 meter'], correctIndex: 2, points: 10 },
        { id: 'mtk-q5', type: 'PG', prompt: 'Gradien garis yang melalui titik A(2, -3) dan titik B(6, 5) adalah ....', options: ['-2', '-1/2', '1/2', '2'], correctIndex: 3, points: 10 },
        { id: 'mtk-q6', type: 'PG', prompt: 'Sebuah tabung berjari-jari 7 cm dan tinggi 10 cm (π = 22/7). Volume tabung tersebut adalah ....', options: ['440 cm³', '770 cm³', '1.540 cm³', '3.080 cm³'], correctIndex: 2, points: 10 },
        { id: 'mtk-q7', type: 'PG', prompt: 'Nilai ulangan Matematika 8 siswa adalah: 7, 8, 6, 9, 8, 7, 10, 9. Rata-rata nilai tersebut adalah ....', options: ['7,5', '8,0', '8,25', '8,5'], correctIndex: 1, points: 10 },
        { id: 'mtk-q8', type: 'PG', prompt: 'Pada pelemparan sebuah dadu bermata enam satu kali, peluang muncul mata dadu bilangan prima adalah ....', options: ['1/6', '1/3', '1/2', '2/3'], correctIndex: 2, points: 10 },
      ],
    },
    {
      id: 'exam-bin-9',
      title: 'Ujian Sekolah Bahasa Indonesia',
      subject: 'Bahasa Indonesia',
      gradeLevel: 'IX',
      durationMinutes: 40,
      maxViolations: 3,
      showScoreToStudent: true,
      token: 'BIN2026',
      questions: [
        { id: 'bin-q1', type: 'PG', prompt: 'Perbaikan kalimat efektif yang tepat untuk "Para siswa-siswa kelas IX diharapkan segera masuk" adalah ....', options: ['Menghilangkan kata "segera"', 'Menghilangkan kata "para" atau mengubah "siswa-siswa" menjadi "siswa"', 'Menambah kata "semuanya"', 'Mengubah kata "masuk"'], correctIndex: 1, points: 10 },
        { id: 'bin-q2', type: 'PG', prompt: 'Teks yang bertujuan meyakinkan pembaca disertai alasan dan bukti logis disebut teks ....', options: ['Narasi', 'Deskripsi', 'Argumentasi', 'Prosedur'], correctIndex: 2, points: 10 },
        { id: 'bin-q3', type: 'PG', prompt: '"Angin malam berbisik lirih membelai dedaunan." Kalimat tersebut bermajas ....', options: ['Hiperbola', 'Personifikasi', 'Metafora', 'Simile'], correctIndex: 1, points: 10 },
        { id: 'bin-q4', type: 'PG', prompt: 'Penulisan kata baku yang tepat sesuai KBBI adalah ....', options: ['apotik, ijasah, aktifitas', 'apotek, ijazah, aktivitas', 'apotek, ijasah, aktifitas', 'apotik, ijazah, aktivitas'], correctIndex: 1, points: 10 },
        { id: 'bin-q5', type: 'ESAI', prompt: 'Tuliskan satu paragraf singkat (3–4 kalimat) tentang manfaat gemar membaca bagi pelajar SMP dengan ejaan yang baku!', options: [], correctIndex: 0, essayRubric: 'Paragraf 3-4 kalimat koheren, tema manfaat membaca, ejaan & tanda baca tepat.', points: 20 },
      ],
    },
    {
      id: 'exam-ipa-all',
      title: 'Ujian Simulasi IPA Terpadu',
      subject: 'IPA Terpadu',
      gradeLevel: 'SEMUA',
      durationMinutes: 30,
      maxViolations: 3,
      showScoreToStudent: true,
      token: 'IPA2026',
      questions: [
        { id: 'ipa-q1', type: 'PG', prompt: 'Sebuah benda bermassa 4 kg didorong gaya 20 N di atas lantai licin. Percepatan benda adalah ....', options: ['0,2 m/s²', '4 m/s²', '5 m/s²', '80 m/s²'], correctIndex: 2, points: 10 },
        { id: 'ipa-q2', type: 'PG', prompt: 'Organel sel tumbuhan yang mengandung klorofil untuk fotosintesis adalah ....', options: ['Mitokondria', 'Kloroplas', 'Ribosom', 'Vakuola'], correctIndex: 1, points: 10 },
        { id: 'ipa-q3', type: 'PG', prompt: 'Sebuah lampu berhambatan 12 Ohm dipasang pada tegangan 24 Volt. Kuat arusnya adalah ....', options: ['0,5 A', '2 A', '12 A', '288 A'], correctIndex: 1, points: 10 },
        { id: 'ipa-q4', type: 'PG', prompt: 'Simbiosis antara anggrek yang menempel pada pohon mangga tanpa merugikannya disebut ....', options: ['Mutualisme', 'Komensalisme', 'Parasitisme', 'Amensalisme'], correctIndex: 1, points: 10 },
        { id: 'ipa-q5', type: 'ESAI', prompt: 'Jelaskan mengapa kabel listrik di tepi jalan dipasang agak kendur pada siang hari!', options: [], correctIndex: 0, essayRubric: 'Agar saat malam/suhu dingin kabel tidak putus ketika mengalami penyusutan.', points: 20 },
      ],
    },
  ];

  for (const ex of seedExams) {
    if (existingExamIds.has(ex.id)) continue;
    const examBatch = writeBatch(db);
    const tokenHash = await sha256Hex(`${ex.id}:${ex.token.toUpperCase()}`);
    const defaultDate = new Date().toISOString().slice(0, 10);
    examBatch.set(doc(db, 'exams', ex.id), {
      id: ex.id,
      title: ex.title,
      subject: ex.subject,
      subjectCode: ex.id.includes('mtk') ? 'MTK' : ex.id.includes('bin') ? 'BIN' : 'IPA',
      gradeLevel: ex.gradeLevel,
      sessionId: 'sesi-1',
      sessionName: 'Sesi 1 (Pagi)',
      sessionDate: defaultDate,
      startTime: '07:30',
      endTime: '09:00',
      room: 'Lab Komputer 1 & 2',
      durationMinutes: ex.durationMinutes,
      maxViolations: ex.maxViolations,
      showScoreToStudent: ex.showScoreToStudent,
      active: true,
      questionCount: ex.questions.length,
      tokenHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    examBatch.set(doc(db, 'exams', ex.id, 'secrets', 'config'), {
      token: ex.token,
      updatedAt: serverTimestamp(),
    });
    const keysMap: Record<string, { type: QuestionType; correctIndex: number; essayRubric: string; points: number }> = {};
    ex.questions.forEach((q, idx) => {
      examBatch.set(doc(db, 'exams', ex.id, 'questions', q.id), {
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        options: q.type === 'ESAI' ? [] : q.options,
        points: q.points,
        order: idx,
      });
      keysMap[q.id] = {
        type: q.type,
        correctIndex: q.correctIndex,
        essayRubric: q.essayRubric ?? '',
        points: q.points,
      };
    });
    examBatch.set(doc(db, 'exams', ex.id, 'grading', 'keys'), {
      answers: keysMap,
      updatedAt: serverTimestamp(),
    });

    try {
      await examBatch.commit();
      addedExams++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `seed/${ex.id}`);
    }
  }

  return { addedStudents, addedSessions, addedExams };
}

export async function developerPurgeSeedData(): Promise<{
  deletedStudents: number;
  deletedExams: number;
  deletedSessions: number;
  deletedAttempts: number;
}> {
  let deletedStudents = 0;
  let deletedExams = 0;
  let deletedSessions = 0;
  let deletedAttempts = 0;

  try {
    const [stuSnap, examSnap, sesSnap, attSnap] = await Promise.all([
      getDocs(collection(db, 'students')),
      getDocs(collection(db, 'exams')),
      getDocs(collection(db, 'examSessions')),
      getDocs(collection(db, 'attempts')),
    ]);

    const deleteRefs: Array<ReturnType<typeof doc>> = [];
    const lookupHashesToDelete = new Set<string>();

    for (const code of SEED_STUDENT_CODES) {
      lookupHashesToDelete.add(await sha256Hex(code.toUpperCase()));
    }

    for (const d of stuSnap.docs) {
      if (!SEED_STUDENT_IDS.has(d.id)) continue;
      deleteRefs.push(d.ref);
      deletedStudents++;
      const data = d.data();
      if (typeof data.lookupHash === 'string' && data.lookupHash) {
        lookupHashesToDelete.add(data.lookupHash);
      }
      const rawCode = String(data.kodeUnik ?? data.pin ?? '').trim().toUpperCase();
      if (rawCode.length >= 4) {
        lookupHashesToDelete.add(await sha256Hex(rawCode));
      }
    }

    for (const h of lookupHashesToDelete) {
      deleteRefs.push(doc(db, 'studentLookup', h));
    }

    const realExamSessionIds = new Set<string>();
    const realExamSessionNames = new Set<string>();

    for (const d of examSnap.docs) {
      const data = d.data();
      if (!SEED_EXAM_IDS.has(d.id)) {
        if (typeof data.sessionId === 'string' && data.sessionId) {
          realExamSessionIds.add(data.sessionId);
        }
        if (typeof data.sessionName === 'string' && data.sessionName) {
          realExamSessionNames.add(data.sessionName.trim().toLowerCase());
        }
        continue;
      }

      const qSnap = await getDocs(collection(db, 'exams', d.id, 'questions'));
      for (const qd of qSnap.docs) {
        deleteRefs.push(qd.ref);
      }
      deleteRefs.push(doc(db, 'exams', d.id, 'secrets', 'config'));
      deleteRefs.push(doc(db, 'exams', d.id, 'grading', 'keys'));
      deleteRefs.push(d.ref);
      deletedExams++;
    }

    for (const d of attSnap.docs) {
      const data = d.data();
      const examId = String(data.examId ?? '');
      const studentId = String(data.studentId ?? '');
      if (SEED_EXAM_IDS.has(examId) || SEED_STUDENT_IDS.has(studentId)) {
        deleteRefs.push(d.ref);
        deletedAttempts++;
      }
    }

    for (const d of sesSnap.docs) {
      if (!SEED_SESSION_IDS.has(d.id)) continue;
      const sesName = String(d.data().name ?? '').trim().toLowerCase();
      if (realExamSessionIds.has(d.id) || (sesName && realExamSessionNames.has(sesName))) {
        continue;
      }
      deleteRefs.push(d.ref);
      deletedSessions++;
    }

    const CHUNK = 100;
    for (let i = 0; i < deleteRefs.length; i += CHUNK) {
      const batch = writeBatch(db);
      deleteRefs.slice(i, i + CHUNK).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    return { deletedStudents, deletedExams, deletedSessions, deletedAttempts };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'seed-purge');
  }
}

export async function fetchActivePublicExams(includeSeed = false): Promise<ExamPublic[]> {
  try {
    const q = query(collection(db, 'exams'), where('active', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .filter((d) => includeSeed || !SEED_EXAM_IDS.has(d.id))
      .map((d) => {
        const data = d.data();
        return {
          id: data.id,
          title: data.title,
          subject: data.subject,
          subjectCode: typeof data.subjectCode === 'string' ? data.subjectCode : undefined,
          gradeLevel: data.gradeLevel,
          sessionId: typeof data.sessionId === 'string' ? data.sessionId : undefined,
          sessionName: typeof data.sessionName === 'string' ? data.sessionName : undefined,
          sessionDate: typeof data.sessionDate === 'string' ? data.sessionDate : undefined,
          startTime: typeof data.startTime === 'string' ? data.startTime : undefined,
          endTime: typeof data.endTime === 'string' ? data.endTime : undefined,
          room: typeof data.room === 'string' ? data.room : undefined,
          durationMinutes: data.durationMinutes,
          maxViolations: data.maxViolations,
          showScoreToStudent: data.showScoreToStudent,
          active: Boolean(data.active),
          questionCount: data.questionCount ?? 0,
        };
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'exams');
  }
}

function mapAttemptDoc(data: Record<string, unknown>): ExamAttempt {
  return {
    id: String(data.id),
    studentId: String(data.studentId),
    nisn: String(data.nisn),
    examId: String(data.examId),
    status: (data.status as ExamAttempt['status']) ?? 'BELUM_MULAI',
    answers: (data.answers as Record<string, number | string>) ?? {},
    flagged: Array.isArray(data.flagged) ? (data.flagged as string[]) : [],
    essayScores: (data.essayScores as Record<string, EssayGradeEntry>) ?? {},
    gradingStatus: (data.gradingStatus as GradingStatus) ?? 'OTOMATIS',
    tabViolations: Number(data.tabViolations ?? 0),
    maxViolations: Number(data.maxViolations ?? 3),
    violationLogs: Array.isArray(data.violationLogs)
      ? (data.violationLogs as ExamAttempt['violationLogs'])
      : [],
    startedAt: tsToIso(data.startedAt),
    submittedAt: tsToIso(data.submittedAt),
    score: typeof data.score === 'number' ? data.score : null,
    correctCount: typeof data.correctCount === 'number' ? data.correctCount : null,
    totalQuestions: Number(data.totalQuestions ?? 0),
  };
}

function computeRemainingSeconds(startedAtIso: string | null, durationMinutes: number): number {
  const totalSec = durationMinutes * 60;
  if (!startedAtIso) return totalSec;
  const elapsed = Math.floor((Date.now() - Date.parse(startedAtIso)) / 1000);
  return Math.max(0, totalSec - elapsed);
}

export async function lookupStudentByUniqueCode(
  kodeUnik: string
): Promise<StudentPublic | null> {
  const cleanCode = kodeUnik.trim().toUpperCase();
  if (cleanCode.length < 4) return null;
  const lookupHash = await sha256Hex(cleanCode);
  let lookupSnap;
  try {
    lookupSnap = await getDoc(doc(db, 'studentLookup', lookupHash));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `studentLookup/${lookupHash}`);
  }
  if (!lookupSnap.exists()) return null;
  const stuData = lookupSnap.data();
  return {
    id: String(stuData.studentId),
    nisn: String(stuData.nisn),
    nama: String(stuData.nama),
    kelas: String(stuData.kelas),
    ruang: String(stuData.ruang),
    jenisKelamin: stuData.jenisKelamin === 'P' ? 'P' : 'L',
  };
}

export async function studentVerifyAndLoadExam(params: {
  user: User;
  kodeUnik: string;
  examId: string;
  token: string;
}): Promise<StudentExamPayload> {
  const cleanCode = params.kodeUnik.trim().toUpperCase();
  const cleanToken = params.token.trim().toUpperCase();

  // 1. Verify Student via sha256(kodeUnik) lookup ticket (zero PII listing)
  const student = await lookupStudentByUniqueCode(cleanCode);
  if (!student) {
    throw new Error('Kode Unik siswa tidak ditemukan. Periksa kembali kartu ujian Anda.');
  }

  // 2. Fetch Exam metadata & verify token hash
  let examSnap;
  try {
    examSnap = await getDoc(doc(db, 'exams', params.examId));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `exams/${params.examId}`);
  }
  if (!examSnap.exists() || !examSnap.data().active) {
    throw new Error('Ujian tidak ditemukan atau belum diaktifkan oleh guru.');
  }
  const exData = examSnap.data();

  if (exData.gradeLevel !== 'SEMUA') {
    const stuGrade = extractGradePrefix(student.kelas);
    if (stuGrade !== exData.gradeLevel) {
      throw new Error(
        `Ujian ini khusus tingkat Kelas ${exData.gradeLevel}. Kelas kamu di Data Siswa: ${student.kelas}.`
      );
    }
  }

  const enteredTokenHash = await sha256Hex(`${params.examId}:${cleanToken}`);
  if (enteredTokenHash !== exData.tokenHash) {
    throw new Error('Token ujian tidak sesuai. Minta token yang benar kepada pengawas.');
  }

  // 3. Load Questions (public, no correct answers)
  let qSnap;
  try {
    qSnap = await getDocs(
      query(collection(db, 'exams', params.examId, 'questions'), orderBy('order', 'asc'))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `exams/${params.examId}/questions`);
  }
  const questions: QuestionPublic[] = qSnap.docs.map((d) => {
    const q = d.data();
    const imgUrl = typeof q.imageUrl === 'string' && q.imageUrl.trim() ? q.imageUrl.trim() : undefined;
    return {
      id: q.id,
      type: q.type === 'ESAI' ? 'ESAI' : 'PG',
      prompt: q.prompt,
      options: Array.isArray(q.options) ? q.options : [],
      ...(imgUrl ? { imageUrl: imgUrl } : {}),
      points: Number(q.points ?? 10),
    };
  });

  const exam: ExamPublic = {
    id: exData.id,
    title: exData.title,
    subject: exData.subject,
    subjectCode: typeof exData.subjectCode === 'string' ? exData.subjectCode : undefined,
    gradeLevel: exData.gradeLevel,
    sessionId: typeof exData.sessionId === 'string' ? exData.sessionId : undefined,
    sessionName: typeof exData.sessionName === 'string' ? exData.sessionName : undefined,
    sessionDate: typeof exData.sessionDate === 'string' ? exData.sessionDate : undefined,
    startTime: typeof exData.startTime === 'string' ? exData.startTime : undefined,
    endTime: typeof exData.endTime === 'string' ? exData.endTime : undefined,
    room: typeof exData.room === 'string' ? exData.room : undefined,
    durationMinutes: Number(exData.durationMinutes),
    maxViolations: Number(exData.maxViolations),
    showScoreToStudent: Boolean(exData.showScoreToStudent),
    active: Boolean(exData.active),
    questionCount: questions.length,
  };

  // 4. Get or create deterministic attempt doc: ${uid}_${examId}
  const attemptId = `${params.user.uid}_${exam.id}`;
  const attemptRef = doc(db, 'attempts', attemptId);
  let attSnap;
  try {
    attSnap = await getDoc(attemptRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `attempts/${attemptId}`);
  }

  const hasEssay = questions.some((q) => q.type === 'ESAI');

  if (!attSnap.exists()) {
    const initialDoc = {
      id: attemptId,
      uid: params.user.uid,
      studentEmail: (params.user.email || '').slice(0, 120),
      studentId: student.id,
      nisn: student.nisn,
      studentNama: student.nama,
      studentKelas: student.kelas,
      studentRuang: student.ruang,
      examId: exam.id,
      examTitle: exam.title,
      examSubject: exam.subject,
      hasEssay,
      status: 'BELUM_MULAI',
      answers: {},
      flagged: [],
      essayScores: {},
      gradingStatus: hasEssay ? 'MENUNGGU_KOREKSI' : 'OTOMATIS',
      tabViolations: 0,
      maxViolations: exam.maxViolations,
      violationLogs: [],
      startedAt: null,
      submittedAt: null,
      score: null,
      correctCount: null,
      totalQuestions: questions.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(attemptRef, initialDoc);
      attSnap = await getDoc(attemptRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attempts/${attemptId}`);
    }
  }

  const attempt = mapAttemptDoc(attSnap.data()!);
  const remainingSeconds = computeRemainingSeconds(attempt.startedAt, exam.durationMinutes);

  if (attempt.status === 'SELESAI' && !exam.showScoreToStudent) {
    attempt.score = null;
    attempt.correctCount = null;
  }

  return {
    student,
    exam,
    questions,
    attempt,
    remainingSeconds,
  };
}

export async function startStudentExamAttempt(
  uid: string,
  examId: string,
  durationMinutes: number
): Promise<{ attempt: ExamAttempt; remainingSeconds: number }> {
  const attemptId = `${uid}_${examId}`;
  const attemptRef = doc(db, 'attempts', attemptId);
  try {
    await updateDoc(attemptRef, {
      status: 'SEDANG_UJIAN',
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(attemptRef);
    const attempt = mapAttemptDoc(snap.data()!);
    return {
      attempt,
      remainingSeconds: computeRemainingSeconds(attempt.startedAt, durationMinutes),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attempts/${attemptId}`);
  }
}

export async function saveStudentAttemptAnswer(
  uid: string,
  examId: string,
  answers: Record<string, number | string>,
  flagged: string[]
): Promise<void> {
  const attemptId = `${uid}_${examId}`;
  try {
    await updateDoc(doc(db, 'attempts', attemptId), {
      answers,
      flagged,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attempts/${attemptId}`);
  }
}

export async function reportStudentAttemptViolation(
  uid: string,
  examId: string,
  currentAttempt: ExamAttempt,
  type: ViolationType,
  detail: string
): Promise<ExamAttempt> {
  const attemptId = `${uid}_${examId}`;
  const countsTowardLock =
    type === 'TAB_SWITCH' || type === 'WINDOW_BLUR' || type === 'EXIT_FULLSCREEN';

  const nextViolations = countsTowardLock
    ? currentAttempt.tabViolations + 1
    : currentAttempt.tabViolations;
  const nextStatus =
    nextViolations >= currentAttempt.maxViolations ? 'TERKUNCI' : 'SEDANG_UJIAN';

  const nextLogs = [
    ...currentAttempt.violationLogs.slice(-45),
    {
      id: generateId('vio'),
      timestamp: new Date().toISOString(),
      type,
      detail: detail.slice(0, 200),
    },
  ];

  try {
    await updateDoc(doc(db, 'attempts', attemptId), {
      tabViolations: nextViolations,
      violationLogs: nextLogs,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(doc(db, 'attempts', attemptId));
    return mapAttemptDoc(snap.data()!);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attempts/${attemptId}`);
  }
}

export async function submitAndGradeAttempt(
  uid: string,
  exam: ExamPublic,
  currentAnswers: Record<string, number | string>
): Promise<ExamAttempt> {
  const attemptId = `${uid}_${exam.id}`;
  const attemptRef = doc(db, 'attempts', attemptId);

  try {
    // Step 1: Lock answers and transition atomically to SELESAI
    await updateDoc(attemptRef, {
      status: 'SELESAI',
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Step 2: Now that attempt status == SELESAI, Firestore rules allow reading grading/keys
    const keysSnap = await getDoc(doc(db, 'exams', exam.id, 'grading', 'keys'));
    const keysMap = (keysSnap.data()?.answers ?? {}) as Record<
      string,
      { type: QuestionType; correctIndex: number; points: number }
    >;

    let pgCorrectCount = 0;
    let earnedPoints = 0;
    let totalMaxPoints = 0;
    let hasEssay = false;

    for (const [qId, meta] of Object.entries(keysMap)) {
      const pts = Number(meta.points ?? (meta.type === 'ESAI' ? 20 : 10));
      totalMaxPoints += pts;
      if (meta.type === 'ESAI') {
        hasEssay = true;
      } else if (currentAnswers[qId] === meta.correctIndex) {
        pgCorrectCount++;
        earnedPoints += pts;
      }
    }

    const score = totalMaxPoints > 0 ? Math.round((earnedPoints / totalMaxPoints) * 100) : 0;
    const gradingStatus: GradingStatus = hasEssay ? 'MENUNGGU_KOREKSI' : 'OTOMATIS';

    await updateDoc(attemptRef, {
      score,
      correctCount: pgCorrectCount,
      gradingStatus,
      updatedAt: serverTimestamp(),
    });

    const finalSnap = await getDoc(attemptRef);
    const finalized = mapAttemptDoc(finalSnap.data()!);
    if (!exam.showScoreToStudent) {
      finalized.score = null;
      finalized.correctCount = null;
    }
    return finalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attempts/${attemptId}`);
  }
}

export async function fetchStudentLatestAttempt(
  uid: string,
  exam: ExamPublic
): Promise<{ attempt: ExamAttempt; remainingSeconds: number } | null> {
  const attemptId = `${uid}_${exam.id}`;
  try {
    const snap = await getDoc(doc(db, 'attempts', attemptId));
    if (!snap.exists()) return null;
    const attempt = mapAttemptDoc(snap.data()!);
    const remainingSeconds = computeRemainingSeconds(attempt.startedAt, exam.durationMinutes);
    if (attempt.status === 'SELESAI' && !exam.showScoreToStudent) {
      attempt.score = null;
      attempt.correctCount = null;
    }
    return { attempt, remainingSeconds };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `attempts/${attemptId}`);
  }
}

// ---------------- ADMIN REAL-TIME & CRUD ----------------

export async function loadAdminOverviewOnce(role: StaffRole = 'developer'): Promise<AdminOverviewPayload> {
  const isAdmin = role === 'developer' || role === 'school_admin';
  const isDeveloper = role === 'developer';
  try {
    const [stuSnap, examSnap, sesSnap, attSnap, teacherSnap, schoolAdminSnap] = await Promise.all([
      getDocs(collection(db, 'students')),
      getDocs(collection(db, 'exams')),
      getDocs(collection(db, 'examSessions')),
      getDocs(collection(db, 'attempts')),
      isAdmin ? getDocs(collection(db, 'teachers')) : Promise.resolve(null),
      isDeveloper ? getDocs(collection(db, 'schoolAdmins')) : Promise.resolve(null),
    ]);

    const students: Student[] = stuSnap.docs
      .filter((d) => isDeveloper || !SEED_STUDENT_IDS.has(d.id))
      .map((d) => {
        const s = d.data();
        const code = String(s.kodeUnik ?? s.pin ?? '').toUpperCase();
        return {
          id: String(s.id ?? d.id),
          nisn: String(s.nisn ?? ''),
          nama: String(s.nama ?? ''),
          kelas: String(s.kelas ?? ''),
          ruang: String(s.ruang ?? ''),
          jenisKelamin: (s.jenisKelamin === 'P' ? 'P' : 'L') as 'L' | 'P',
          kodeUnik: code,
          pin: code,
        };
      })
      .sort((a, b) => a.kelas.localeCompare(b.kelas) || a.nama.localeCompare(b.nama));

    const teachers: TeacherAccount[] = teacherSnap
      ? teacherSnap.docs
          .map((d) => mapTeacherDoc(d.data(), d.id))
          .sort((a, b) => a.username.localeCompare(b.username))
      : [];

    const schoolAdmins: SchoolAdminAccount[] = schoolAdminSnap
      ? schoolAdminSnap.docs
          .map((d) => mapSchoolAdminDoc(d.data(), d.id))
          .sort((a, b) => a.username.localeCompare(b.username))
      : [];

    const visibleExamDocs = examSnap.docs.filter(
      (d) => isDeveloper || !SEED_EXAM_IDS.has(d.id)
    );

    const exams: ExamAdmin[] = await Promise.all(
      visibleExamDocs.map(async (d) => {
        const e = d.data();
        const [qSnap, secSnap, keySnap] = await Promise.all([
          getDocs(query(collection(db, 'exams', e.id, 'questions'), orderBy('order', 'asc'))),
          getDoc(doc(db, 'exams', e.id, 'secrets', 'config')),
          getDoc(doc(db, 'exams', e.id, 'grading', 'keys')),
        ]);
        const keysMap = (keySnap.data()?.answers ?? {}) as Record<
          string,
          { correctIndex?: number; essayRubric?: string; points?: number }
        >;
        const questions: QuestionAdmin[] = qSnap.docs.map((qd) => {
          const q = qd.data();
          const k = keysMap[q.id] ?? {};
          const imgUrl =
            typeof q.imageUrl === 'string' && q.imageUrl.trim() ? q.imageUrl.trim() : undefined;
          return {
            id: q.id,
            type: q.type === 'ESAI' ? 'ESAI' : 'PG',
            prompt: q.prompt,
            options: Array.isArray(q.options) ? q.options : [],
            ...(imgUrl ? { imageUrl: imgUrl } : {}),
            points: Number(q.points ?? 10),
            correctIndex: typeof k.correctIndex === 'number' ? k.correctIndex : 0,
            essayRubric: typeof k.essayRubric === 'string' ? k.essayRubric : '',
          };
        });
        return {
          id: e.id,
          title: e.title,
          subject: e.subject,
          subjectCode: typeof e.subjectCode === 'string' ? e.subjectCode : undefined,
          gradeLevel: e.gradeLevel,
          sessionId: typeof e.sessionId === 'string' ? e.sessionId : undefined,
          sessionName: typeof e.sessionName === 'string' ? e.sessionName : undefined,
          sessionDate: typeof e.sessionDate === 'string' ? e.sessionDate : undefined,
          startTime: typeof e.startTime === 'string' ? e.startTime : undefined,
          endTime: typeof e.endTime === 'string' ? e.endTime : undefined,
          room: typeof e.room === 'string' ? e.room : undefined,
          durationMinutes: Number(e.durationMinutes),
          maxViolations: Number(e.maxViolations),
          showScoreToStudent: Boolean(e.showScoreToStudent),
          active: Boolean(e.active),
          questionCount: questions.length,
          token: secSnap.data()?.token ?? '------',
          questions,
        };
      })
    );

    const usedSessionIds = new Set(
      exams.map((ex) => ex.sessionId).filter((v): v is string => Boolean(v))
    );
    const usedSessionNames = new Set(
      exams
        .map((ex) => ex.sessionName?.trim().toLowerCase())
        .filter((v): v is string => Boolean(v))
    );

    const sessions: ExamSession[] = sesSnap.docs
      .filter((d) => {
        if (isDeveloper || !SEED_SESSION_IDS.has(d.id)) return true;
        const sesName = String(d.data().name ?? '').trim().toLowerCase();
        return usedSessionIds.has(d.id) || (Boolean(sesName) && usedSessionNames.has(sesName));
      })
      .map((d) => {
        const data = d.data();
        const rawPlan = Array.isArray(data.roomPlan)
          ? (data.roomPlan as Array<Record<string, unknown>>).map((item) => ({
              room: String(item.room ?? ''),
              classes: Array.isArray(item.classes)
                ? item.classes.map((c) => String(c))
                : [],
              studentCount: Number(item.studentCount ?? 0),
            }))
          : undefined;
        return {
          id: String(data.id),
          examName: typeof data.examName === 'string' ? data.examName : undefined,
          name: String(data.name),
          date: String(data.date),
          startTime: String(data.startTime),
          endTime: String(data.endTime),
          room: String(data.room),
          ...(rawPlan && rawPlan.length > 0 ? { roomPlan: rawPlan } : {}),
          ...(typeof data.gradeLevel === 'string'
            ? { gradeLevel: data.gradeLevel as 'VII' | 'VIII' | 'IX' | 'SEMUA' }
            : {}),
          notes: typeof data.notes === 'string' ? data.notes : '',
          active: Boolean(data.active),
        };
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const attempts: MonitorAttemptRow[] = attSnap.docs
      .filter((d) => {
        if (isDeveloper) return true;
        const data = d.data();
        return (
          !SEED_EXAM_IDS.has(String(data.examId ?? '')) &&
          !SEED_STUDENT_IDS.has(String(data.studentId ?? ''))
        );
      })
      .map((d) => {
        const data = d.data();
        return {
          attempt: mapAttemptDoc(data),
          student: {
            id: String(data.studentId),
            nisn: String(data.nisn),
            nama: String(data.studentNama),
            kelas: String(data.studentKelas),
            ruang: String(data.studentRuang),
            jenisKelamin: 'L',
          },
          examTitle: String(data.examTitle ?? ''),
          examSubject: String(data.examSubject ?? ''),
          hasEssay: Boolean(data.hasEssay),
        };
      });

    return { students, exams, sessions, attempts, teachers, schoolAdmins };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin-overview');
  }
}

export function subscribeAttemptsRealtime(
  onUpdate: (rows: MonitorAttemptRow[]) => void,
  role: StaffRole = 'developer'
): () => void {
  const isDeveloper = role === 'developer';
  return onSnapshot(
    collection(db, 'attempts'),
    (snap) => {
      const rows: MonitorAttemptRow[] = snap.docs
        .filter((d) => {
          if (isDeveloper) return true;
          const data = d.data();
          return (
            !SEED_EXAM_IDS.has(String(data.examId ?? '')) &&
            !SEED_STUDENT_IDS.has(String(data.studentId ?? ''))
          );
        })
        .map((d) => {
          const data = d.data();
          return {
            attempt: mapAttemptDoc(data),
            student: {
              id: String(data.studentId),
              nisn: String(data.nisn),
              nama: String(data.studentNama),
              kelas: String(data.studentKelas),
              ruang: String(data.studentRuang),
              jenisKelamin: 'L',
            },
            examTitle: String(data.examTitle ?? ''),
            examSubject: String(data.examSubject ?? ''),
            hasEssay: Boolean(data.hasEssay),
          };
        });
      onUpdate(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'attempts');
    }
  );
}

export async function adminCreateStudent(input: Omit<Student, 'id'>): Promise<void> {
  const cleanNisn = input.nisn.trim();
  if (!/^\d{6,15}$/.test(cleanNisn)) {
    throw new Error('NISN harus berupa 6–15 digit angka.');
  }
  const existing = await getDocs(
    query(collection(db, 'students'), where('nisn', '==', cleanNisn))
  );
  if (!existing.empty) {
    throw new Error('NISN sudah terdaftar di Data Siswa.');
  }

  const rawCode = (input.kodeUnik || input.pin || '').trim().toUpperCase();
  const cleanCode =
    rawCode.length >= 4
      ? rawCode.slice(0, 24)
      : generateStudentUniqueCode(input.kelas, input.nama);

  const id = generateId('stu');
  const lookupHash = await sha256Hex(cleanCode);
  const batch = writeBatch(db);
  batch.set(doc(db, 'students', id), {
    id,
    nisn: cleanNisn,
    nama: input.nama.trim().slice(0, 80),
    kelas: input.kelas.trim().slice(0, 20),
    ruang: input.ruang.trim().slice(0, 40),
    jenisKelamin: input.jenisKelamin === 'P' ? 'P' : 'L',
    kodeUnik: cleanCode,
    pin: cleanCode,
    lookupHash,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'studentLookup', lookupHash), {
    studentId: id,
    nisn: cleanNisn,
    nama: input.nama.trim().slice(0, 80),
    kelas: input.kelas.trim().slice(0, 20),
    ruang: input.ruang.trim().slice(0, 40),
    jenisKelamin: input.jenisKelamin === 'P' ? 'P' : 'L',
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `students/${id}`);
  }
}

export async function adminUpdateStudent(
  student: Student,
  patch: Partial<Omit<Student, 'id'>>
): Promise<void> {
  const nextNisn = (patch.nisn ?? student.nisn).trim();
  const nextCode = (patch.kodeUnik ?? patch.pin ?? student.kodeUnik ?? student.pin)
    .trim()
    .toUpperCase();
  const nextNama = (patch.nama ?? student.nama).trim().slice(0, 80);
  const nextKelas = (patch.kelas ?? student.kelas).trim().slice(0, 20);
  const nextRuang = (patch.ruang ?? student.ruang).trim().slice(0, 40);
  const nextJK =
    patch.jenisKelamin === 'P' ? 'P' : patch.jenisKelamin === 'L' ? 'L' : student.jenisKelamin;

  if (!/^\d{6,15}$/.test(nextNisn)) {
    throw new Error('NISN harus berupa 6–15 digit angka.');
  }
  if (nextCode.length < 4 || nextCode.length > 24) {
    throw new Error('Kode Unik siswa harus 4–24 karakter.');
  }
  if (!nextNama) {
    throw new Error('Nama siswa wajib diisi.');
  }

  const oldSnap = await getDoc(doc(db, 'students', student.id));
  const oldHash = oldSnap.data()?.lookupHash as string | undefined;
  const newHash = await sha256Hex(nextCode);

  const batch = writeBatch(db);
  if (oldHash && oldHash !== newHash) {
    batch.delete(doc(db, 'studentLookup', oldHash));
  }
  batch.update(doc(db, 'students', student.id), {
    nisn: nextNisn,
    nama: nextNama,
    kelas: nextKelas,
    ruang: nextRuang,
    jenisKelamin: nextJK,
    kodeUnik: nextCode,
    pin: nextCode,
    lookupHash: newHash,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'studentLookup', newHash), {
    studentId: student.id,
    nisn: nextNisn,
    nama: nextNama,
    kelas: nextKelas,
    ruang: nextRuang,
    jenisKelamin: nextJK,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${student.id}`);
  }
}

export async function adminDeleteStudent(studentId: string): Promise<void> {
  try {
    const snap = await getDoc(doc(db, 'students', studentId));
    const oldHash = snap.data()?.lookupHash as string | undefined;
    const batch = writeBatch(db);
    batch.delete(doc(db, 'students', studentId));
    if (oldHash) {
      batch.delete(doc(db, 'studentLookup', oldHash));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `students/${studentId}`);
  }
}

export async function adminImportStudentsBulk(
  rows: Array<{
    nisn: string;
    nama: string;
    kelas?: string;
    ruang?: string;
    jenisKelamin?: string;
    kodeUnik?: string;
    pin?: string;
  }>,
  options?: {
    overrideKelas?: string;
    defaultKelas?: string;
    defaultRuang?: string;
  }
): Promise<{ added: number; skipped: number }> {
  const existingSnap = await getDocs(collection(db, 'students'));
  const existingNisn = new Set(existingSnap.docs.map((d) => String(d.data().nisn)));
  const existingCodes = new Set(
    existingSnap.docs.map((d) => String(d.data().kodeUnik ?? d.data().pin ?? '').toUpperCase())
  );

  const forcedKelas = options?.overrideKelas?.trim().slice(0, 20) || '';
  const fallbackKelas = options?.defaultKelas?.trim().slice(0, 20) || 'IX A';
  const fallbackRuang = options?.defaultRuang?.trim().slice(0, 40) || 'Belum Diatur';

  let added = 0;
  let skipped = 0;
  let batch = writeBatch(db);
  let batchStudents = 0;

  try {
    for (const r of rows.slice(0, 500)) {
      const cleanNisn = (r.nisn || '').replace(/\D/g, '').trim();
      const cleanNama = (r.nama || '').trim().slice(0, 80);
      if (!/^\d{6,15}$/.test(cleanNisn) || !cleanNama || existingNisn.has(cleanNisn)) {
        skipped++;
        continue;
      }
      existingNisn.add(cleanNisn);
      const id = generateId('stu');
      const kelas = (forcedKelas || r.kelas?.trim() || fallbackKelas).slice(0, 20);
      const ruang = (r.ruang?.trim() || fallbackRuang).slice(0, 40);
      const jk = r.jenisKelamin === 'P' ? 'P' : 'L';
      let code = (r.kodeUnik || r.pin || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 24);
      if (code.length < 4 || code === '123456' || existingCodes.has(code)) {
        do {
          code = generateStudentUniqueCode(kelas, cleanNama);
        } while (existingCodes.has(code));
      }
      existingCodes.add(code);
      const lookupHash = await sha256Hex(code);

      batch.set(doc(db, 'students', id), {
        id,
        nisn: cleanNisn,
        nama: cleanNama,
        kelas,
        ruang,
        jenisKelamin: jk,
        kodeUnik: code,
        pin: code,
        lookupHash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'studentLookup', lookupHash), {
        studentId: id,
        nisn: cleanNisn,
        nama: cleanNama,
        kelas,
        ruang,
        jenisKelamin: jk,
      });
      added++;
      batchStudents++;

      if (batchStudents >= 25) {
        await batch.commit();
        batch = writeBatch(db);
        batchStudents = 0;
      }
    }

    if (batchStudents > 0) {
      await batch.commit();
    }
    return { added, skipped };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'students');
  }
}

export async function adminSyncAllStudentUniqueCodes(students: Student[]): Promise<number> {
  const usedCodes = new Set(
    students
      .map((s) => (s.kodeUnik || '').trim().toUpperCase())
      .filter((c) => c.length >= 4 && c !== '123456')
  );
  let updated = 0;

  for (const stu of students) {
    const snap = await getDoc(doc(db, 'students', stu.id));
    if (!snap.exists()) continue;
    const data = snap.data();
    let code = String(data.kodeUnik ?? '').trim().toUpperCase();
    const needsNewCode = code.length < 4 || code === '123456';
    if (needsNewCode) {
      do {
        code = generateStudentUniqueCode(stu.kelas, stu.nama);
      } while (usedCodes.has(code));
      usedCodes.add(code);
    }
    const targetHash = await sha256Hex(code);
    const oldHash = typeof data.lookupHash === 'string' ? data.lookupHash : '';
    const lookupSnap = await getDoc(doc(db, 'studentLookup', targetHash));

    if (!needsNewCode && oldHash === targetHash && lookupSnap.exists()) {
      continue;
    }

    const batch = writeBatch(db);
    if (oldHash && oldHash !== targetHash) {
      batch.delete(doc(db, 'studentLookup', oldHash));
    }
    batch.update(doc(db, 'students', stu.id), {
      kodeUnik: code,
      pin: code,
      lookupHash: targetHash,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'studentLookup', targetHash), {
      studentId: stu.id,
      nisn: stu.nisn,
      nama: stu.nama,
      kelas: stu.kelas,
      ruang: stu.ruang,
      jenisKelamin: stu.jenisKelamin,
    });
    await batch.commit();
    updated++;
  }
  return updated;
}

// ---------------- DEVELOPER: PROVISION SCHOOL TU ADMIN ACCOUNTS ----------------

export async function developerGenerateSchoolAdmins(input: {
  count: number;
  displayNames?: string[];
  roleLabel?: string;
  existingCount?: number;
}): Promise<SchoolAdminAccount[]> {
  const devUid = auth.currentUser?.uid;
  if (!devUid) {
    throw new Error('Masuk sebagai Developer terlebih dahulu.');
  }

  const total = Math.min(10, Math.max(1, Math.round(input.count)));
  const roleLabel = (input.roleLabel ?? 'Petugas TU Sekolah').trim().slice(0, 80);
  const startIndex = (input.existingCount ?? 0) + 1;
  const created: SchoolAdminAccount[] = [];

  for (let i = 0; i < total; i++) {
    const seq = startIndex + i;
    const customName = input.displayNames?.[i]?.trim();
    const displayName = (customName || `Admin TU ${String(seq).padStart(2, '0')}`).slice(0, 80);

    let uid = '';
    let creds = generateStaffCredentials('tu', seq, customName);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        uid = await provisionTeacherAuthAccount(creds.username, creds.password);
        break;
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        if (code === 'auth/email-already-in-use') {
          creds = generateStaffCredentials('tu', seq, customName, attempt + 1);
          continue;
        }
        if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
          throw new Error(
            'Metode login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password).'
          );
        }
        throw err;
      }
    }

    if (!uid) {
      throw new Error('Gagal membuat akun autentikasi Admin TU. Coba ulangi.');
    }

    const adminDoc = {
      uid,
      username: creds.username,
      displayName,
      roleLabel,
      generatedPassword: creds.password,
      active: true,
      createdByUid: devUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'schoolAdmins', uid), adminDoc);
      created.push({
        uid,
        username: creds.username,
        displayName,
        roleLabel,
        generatedPassword: creds.password,
        active: true,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `schoolAdmins/${uid}`);
    }
  }

  return created;
}

export async function developerToggleSchoolAdminActive(
  adminAcc: SchoolAdminAccount
): Promise<void> {
  try {
    await updateDoc(doc(db, 'schoolAdmins', adminAcc.uid), {
      active: !adminAcc.active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `schoolAdmins/${adminAcc.uid}`);
  }
}

export async function developerDeleteSchoolAdmin(adminUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'schoolAdmins', adminUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `schoolAdmins/${adminUid}`);
  }
}

// ---------------- ADMIN TU / DEVELOPER: PROVISION TEACHER ACCOUNTS ----------------

export async function adminGenerateTeachers(input: {
  count: number;
  displayNames?: string[];
  entries?: Array<{ displayName: string; subject?: string }>;
  subject?: string;
  existingCount?: number;
}): Promise<TeacherAccount[]> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid) {
    throw new Error('Masuk sebagai Admin TU atau Developer terlebih dahulu.');
  }

  const entryList = input.entries && input.entries.length > 0 ? input.entries.slice(0, 100) : null;
  const total = entryList
    ? entryList.length
    : Math.min(100, Math.max(1, Math.round(input.count)));
  const fallbackSubject = (input.subject ?? '').trim().slice(0, 80);
  const startIndex = (input.existingCount ?? 0) + 1;
  const created: TeacherAccount[] = [];

  for (let i = 0; i < total; i++) {
    const seq = startIndex + i;
    const entry = entryList?.[i];
    const customName = entry?.displayName?.trim() || input.displayNames?.[i]?.trim();
    const displayName = (customName || `Guru Pengampu ${String(seq).padStart(2, '0')}`).slice(0, 80);
    const subject = (entry?.subject?.trim() || fallbackSubject).slice(0, 80);

    let uid = '';
    let creds = generateStaffCredentials('guru', seq, customName);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        uid = await provisionTeacherAuthAccount(creds.username, creds.password);
        break;
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        if (code === 'auth/email-already-in-use') {
          creds = generateStaffCredentials('guru', seq, customName, attempt + 1);
          continue;
        }
        if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
          throw new Error(
            'Metode login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password).'
          );
        }
        throw err;
      }
    }

    if (!uid) {
      throw new Error('Gagal membuat akun autentikasi guru. Coba ulangi.');
    }

    const teacherDoc = {
      uid,
      username: creds.username,
      displayName,
      subject,
      generatedPassword: creds.password,
      active: true,
      createdByUid: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'teachers', uid), teacherDoc);
      created.push({
        uid,
        username: creds.username,
        displayName,
        subject,
        generatedPassword: creds.password,
        active: true,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `teachers/${uid}`);
    }
  }

  return created;
}

export async function adminToggleTeacherActive(teacher: TeacherAccount): Promise<void> {
  try {
    await updateDoc(doc(db, 'teachers', teacher.uid), {
      active: !teacher.active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teachers/${teacher.uid}`);
  }
}

export async function adminDeleteTeacher(teacherUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'teachers', teacherUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `teachers/${teacherUid}`);
  }
}

export async function adminCreateSession(input: {
  examName?: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  room: string;
  roomPlan?: Array<{ room: string; classes: string[]; studentCount: number }>;
  gradeLevel?: 'VII' | 'VIII' | 'IX' | 'SEMUA';
  notes?: string;
  active?: boolean;
}): Promise<string> {
  const id = generateId('sesi');
  const cleanPlan = (input.roomPlan ?? [])
    .slice(0, 20)
    .map((p) => ({
      room: p.room.trim().slice(0, 40),
      classes: p.classes.slice(0, 30).map((c) => c.trim().slice(0, 20)),
      studentCount: Math.max(0, Math.round(Number(p.studentCount) || 0)),
    }))
    .filter((p) => p.room.length > 0);
  const cleanExamName = input.examName?.trim().slice(0, 120);
  try {
    await setDoc(doc(db, 'examSessions', id), {
      id,
      ...(cleanExamName ? { examName: cleanExamName } : {}),
      name: input.name.trim().slice(0, 80),
      date: input.date.trim().slice(0, 20),
      startTime: input.startTime.trim().slice(0, 10),
      endTime: input.endTime.trim().slice(0, 10),
      room: input.room.trim().slice(0, 120) || 'Semua Ruang',
      ...(cleanPlan.length > 0 ? { roomPlan: cleanPlan } : {}),
      ...(input.gradeLevel ? { gradeLevel: input.gradeLevel } : {}),
      notes: (input.notes ?? '').trim().slice(0, 200),
      active: input.active ?? true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `examSessions/${id}`);
  }
}

export async function adminUpdateSession(
  session: ExamSession,
  patch: Partial<Omit<ExamSession, 'id'>>
): Promise<void> {
  const nextExamName =
    patch.examName !== undefined ? patch.examName.trim().slice(0, 120) : session.examName;
  const nextRoomPlanRaw = patch.roomPlan !== undefined ? patch.roomPlan : session.roomPlan;
  const cleanPlan = (nextRoomPlanRaw ?? [])
    .slice(0, 20)
    .map((p) => ({
      room: p.room.trim().slice(0, 40),
      classes: p.classes.slice(0, 30).map((c) => c.trim().slice(0, 20)),
      studentCount: Math.max(0, Math.round(Number(p.studentCount) || 0)),
    }))
    .filter((p) => p.room.length > 0);
  const nextGradeLevel =
    patch.gradeLevel !== undefined ? patch.gradeLevel : session.gradeLevel;

  try {
    await updateDoc(doc(db, 'examSessions', session.id), {
      ...(nextExamName ? { examName: nextExamName } : {}),
      name: (patch.name ?? session.name).trim().slice(0, 80),
      date: (patch.date ?? session.date).trim().slice(0, 20),
      startTime: (patch.startTime ?? session.startTime).trim().slice(0, 10),
      endTime: (patch.endTime ?? session.endTime).trim().slice(0, 10),
      room: (patch.room ?? session.room).trim().slice(0, 120) || 'Semua Ruang',
      ...(cleanPlan.length > 0 ? { roomPlan: cleanPlan } : {}),
      ...(nextGradeLevel ? { gradeLevel: nextGradeLevel } : {}),
      notes: (patch.notes ?? session.notes ?? '').trim().slice(0, 200),
      active: typeof patch.active === 'boolean' ? patch.active : session.active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `examSessions/${session.id}`);
  }
}

export async function adminDeleteSession(sessionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'examSessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `examSessions/${sessionId}`);
  }
}

export async function adminAssignRoomsToStudents(params: {
  assignments: Array<{ studentId: string; room: string }>;
  regenerateCodes?: boolean;
}): Promise<{ updatedStudents: number; updatedCodes: number }> {
  if (params.assignments.length === 0) {
    return { updatedStudents: 0, updatedCodes: 0 };
  }

  const targetByStudentId = new Map<string, string>();
  for (const a of params.assignments) {
    const cleanRoom = a.room.trim().slice(0, 40);
    if (a.studentId && cleanRoom) {
      targetByStudentId.set(a.studentId, cleanRoom);
    }
  }
  if (targetByStudentId.size === 0) {
    return { updatedStudents: 0, updatedCodes: 0 };
  }

  try {
    const snap = await getDocs(collection(db, 'students'));
    const usedCodes = new Set<string>();
    const docMap = new Map<string, Record<string, unknown>>();

    for (const d of snap.docs) {
      const data = d.data();
      docMap.set(d.id, data);
      const code = String(data.kodeUnik ?? data.pin ?? '').trim().toUpperCase();
      if (code.length >= 4 && code !== '123456') {
        usedCodes.add(code);
      }
    }

    let updatedStudents = 0;
    let updatedCodes = 0;
    let batch = writeBatch(db);
    let batchCount = 0;

    for (const [stuId, nextRoom] of targetByStudentId.entries()) {
      const data = docMap.get(stuId);
      if (!data) continue;

      const currentRoom = String(data.ruang ?? '').trim();
      const currentCode = String(data.kodeUnik ?? data.pin ?? '').trim().toUpperCase();
      const oldHash = typeof data.lookupHash === 'string' ? data.lookupHash : '';
      const kelas = String(data.kelas ?? 'IX A').trim() || 'IX A';
      const nama = String(data.nama ?? 'Siswa').trim() || 'Siswa';
      const nisn = String(data.nisn ?? '');
      const jk = data.jenisKelamin === 'P' ? 'P' : 'L';

      const missingCode = currentCode.length < 4 || currentCode === '123456';
      const shouldNewCode = Boolean(params.regenerateCodes) || missingCode;

      let nextCode = currentCode;
      if (shouldNewCode) {
        if (currentCode) usedCodes.delete(currentCode);
        do {
          nextCode = generateStudentUniqueCode(kelas, nama);
        } while (usedCodes.has(nextCode));
        usedCodes.add(nextCode);
        updatedCodes++;
      }

      const nextHash = await sha256Hex(nextCode);
      const roomChanged = currentRoom !== nextRoom;
      const hashChanged = oldHash !== nextHash;

      if (!roomChanged && !shouldNewCode && !hashChanged) {
        continue;
      }

      if (oldHash && oldHash !== nextHash) {
        batch.delete(doc(db, 'studentLookup', oldHash));
      }
      batch.update(doc(db, 'students', stuId), {
        ruang: nextRoom,
        kodeUnik: nextCode,
        pin: nextCode,
        lookupHash: nextHash,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'studentLookup', nextHash), {
        studentId: stuId,
        nisn,
        nama: nama.slice(0, 80),
        kelas: kelas.slice(0, 20),
        ruang: nextRoom,
        jenisKelamin: jk,
      });

      updatedStudents++;
      batchCount++;

      if (batchCount >= 40) {
        await batch.commit();
        batch = writeBatch(db);
        batchCount = 0;
      }
    }

    if (batchCount > 0) {
      await batch.commit();
    }

    return { updatedStudents, updatedCodes };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'students-room-assignment');
  }
}

export async function adminSaveSessionSetup(params: {
  editingSession: ExamSession | null;
  examName: string;
  sessionName: string;
  date: string;
  startTime: string;
  endTime: string;
  gradeLevel: 'VII' | 'VIII' | 'IX' | 'SEMUA';
  maxViolations: number;
  showScoreToStudent: boolean;
  notes?: string;
  active: boolean;
  materiList: Array<{
    subject: string;
    shortName?: string;
    subjectCode?: string;
    durationMinutes: number;
  }>;
  existingLinkedExams: ExamAdmin[];
  roomPlan: Array<{ room: string; classes: string[]; studentCount: number }>;
  studentAssignments: Array<{ studentId: string; room: string }>;
  regenerateCodes?: boolean;
}): Promise<{
  sessionId: string;
  createdExams: number;
  updatedExams: number;
  updatedStudents: number;
  updatedCodes: number;
}> {
  const cleanExamName = params.examName.trim().slice(0, 120);
  const cleanSessionName = params.sessionName.trim().slice(0, 80);
  const roomSummary =
    params.roomPlan
      .map((r) => r.room.trim())
      .filter(Boolean)
      .join(', ')
      .slice(0, 120) || 'Belum Diatur';

  let sessionId = params.editingSession?.id ?? '';
  if (params.editingSession) {
    await adminUpdateSession(params.editingSession, {
      examName: cleanExamName,
      name: cleanSessionName,
      date: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
      room: roomSummary,
      roomPlan: params.roomPlan,
      gradeLevel: params.gradeLevel,
      notes: params.notes ?? '',
      active: params.active,
    });
  } else {
    sessionId = await adminCreateSession({
      examName: cleanExamName,
      name: cleanSessionName,
      date: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
      room: roomSummary,
      roomPlan: params.roomPlan,
      gradeLevel: params.gradeLevel,
      notes: params.notes ?? '',
      active: params.active,
    });
  }

  let createdExams = 0;
  let updatedExams = 0;

  // 1. Update already-linked exams in this session with latest schedule, gradeLevel, violations, score visibility
  for (const ex of params.existingLinkedExams) {
    const matchedMateri = params.materiList.find(
      (m) =>
        (m.subjectCode && ex.subjectCode === m.subjectCode) ||
        m.subject.trim().toLowerCase() === ex.subject.trim().toLowerCase()
    );
    await adminUpdateExam(ex, {
      sessionId,
      sessionName: cleanSessionName,
      sessionDate: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
      room: roomSummary,
      gradeLevel: params.gradeLevel,
      maxViolations: params.maxViolations,
      showScoreToStudent: params.showScoreToStudent,
      ...(matchedMateri ? { durationMinutes: matchedMateri.durationMinutes } : {}),
    });
    updatedExams++;
  }

  // 2. Create newly selected materi exams not yet present in this session
  const existingKeys = new Set(
    params.existingLinkedExams.flatMap((ex) => [
      ex.subject.trim().toLowerCase(),
      ...(ex.subjectCode ? [ex.subjectCode.trim().toLowerCase()] : []),
    ])
  );

  for (const m of params.materiList) {
    const subjLow = m.subject.trim().toLowerCase();
    const codeLow = m.subjectCode?.trim().toLowerCase();
    if (existingKeys.has(subjLow) || (codeLow && existingKeys.has(codeLow))) {
      continue;
    }
    const labelSuffix = (m.shortName || m.subject).trim();
    const title = cleanExamName
      ? `${cleanExamName} - ${labelSuffix}`.slice(0, 120)
      : `Ujian ${labelSuffix}`.slice(0, 120);

    await adminCreateExam({
      title,
      subject: m.subject,
      subjectCode: m.subjectCode,
      gradeLevel: params.gradeLevel,
      sessionId,
      sessionName: cleanSessionName,
      sessionDate: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
      room: roomSummary,
      durationMinutes: m.durationMinutes,
      maxViolations: params.maxViolations,
      showScoreToStudent: params.showScoreToStudent,
    });
    createdExams++;
  }

  // 3. Assign rooms & sync student lookup codes
  const roomRes = await adminAssignRoomsToStudents({
    assignments: params.studentAssignments,
    regenerateCodes: params.regenerateCodes,
  });

  return {
    sessionId,
    createdExams,
    updatedExams,
    updatedStudents: roomRes.updatedStudents,
    updatedCodes: roomRes.updatedCodes,
  };
}

function buildOptionalExamFields(input: {
  subjectCode?: string;
  sessionId?: string;
  sessionName?: string;
  sessionDate?: string;
  startTime?: string;
  endTime?: string;
  room?: string;
}): Record<string, string> {
  const out: Record<string, string> = {};
  if (input.subjectCode?.trim()) out.subjectCode = input.subjectCode.trim().slice(0, 20);
  if (input.sessionId?.trim()) out.sessionId = input.sessionId.trim().slice(0, 64);
  if (input.sessionName?.trim()) out.sessionName = input.sessionName.trim().slice(0, 80);
  if (input.sessionDate?.trim()) out.sessionDate = input.sessionDate.trim().slice(0, 20);
  if (input.startTime?.trim()) out.startTime = input.startTime.trim().slice(0, 10);
  if (input.endTime?.trim()) out.endTime = input.endTime.trim().slice(0, 10);
  if (input.room?.trim()) out.room = input.room.trim().slice(0, 120);
  return out;
}

export async function adminCreateExam(input: {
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
}): Promise<string> {
  const id = generateId('exam');
  const token = generateTokenCode();
  const tokenHash = await sha256Hex(`${id}:${token}`);
  const batch = writeBatch(db);
  batch.set(doc(db, 'exams', id), {
    id,
    title: input.title.trim().slice(0, 120),
    subject: input.subject.trim().slice(0, 80),
    ...buildOptionalExamFields(input),
    gradeLevel: input.gradeLevel,
    durationMinutes: Math.min(180, Math.max(5, Math.round(Number(input.durationMinutes) || 45))),
    maxViolations: Math.min(10, Math.max(1, Math.round(Number(input.maxViolations) || 3))),
    showScoreToStudent: Boolean(input.showScoreToStudent),
    active: true,
    questionCount: 0,
    tokenHash,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'exams', id, 'secrets', 'config'), {
    token,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'exams', id, 'grading', 'keys'), {
    answers: {},
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `exams/${id}`);
  }
}

export async function adminCreateKurikulumMerdekaBatch(params: {
  subjectCodes: string[];
  existingExams: ExamAdmin[];
  gradeLevel: 'VII' | 'VIII' | 'IX' | 'SEMUA';
  titlePrefix: string;
  sessionId?: string;
  sessionName?: string;
  sessionDate?: string;
  startTime?: string;
  endTime?: string;
  room?: string;
  maxViolations: number;
  showScoreToStudent: boolean;
  skipExisting?: boolean;
}): Promise<{ created: number; skipped: number }> {
  const selectedSubjects = KURIKULUM_MERDEKA_SMP_SUBJECTS.filter((s) =>
    params.subjectCodes.includes(s.code)
  );
  if (selectedSubjects.length === 0) return { created: 0, skipped: 0 };

  let batch = writeBatch(db);
  let batchExamCount = 0;
  let created = 0;
  let skipped = 0;
  const prefix = params.titlePrefix.trim() || 'Ujian Sekolah';
  const targetSession = (params.sessionName || '').trim().toLowerCase();

  try {
    for (const subj of selectedSubjects) {
      if (params.skipExisting !== false) {
        const exists = params.existingExams.some((ex) => {
          const sameSubj =
            ex.subject.trim().toLowerCase() === subj.name.toLowerCase() ||
            ex.subjectCode === subj.code;
          const sameGrade = ex.gradeLevel === params.gradeLevel;
          const sameSession =
            !targetSession ||
            (ex.sessionName || '').trim().toLowerCase() === targetSession;
          return sameSubj && sameGrade && sameSession;
        });
        if (exists) {
          skipped++;
          continue;
        }
      }

      const id = generateId(`km-${subj.code.toLowerCase()}`);
      const token = generateTokenCode();
      const tokenHash = await sha256Hex(`${id}:${token}`);
      const title = `${prefix} ${subj.shortName}`.slice(0, 120);

      batch.set(doc(db, 'exams', id), {
        id,
        title,
        subject: subj.name.slice(0, 80),
        ...buildOptionalExamFields({
          subjectCode: subj.code,
          sessionId: params.sessionId,
          sessionName: params.sessionName,
          sessionDate: params.sessionDate,
          startTime: params.startTime,
          endTime: params.endTime,
          room: params.room,
        }),
        gradeLevel: params.gradeLevel,
        durationMinutes: Math.round(subj.defaultDuration),
        maxViolations: Math.min(10, Math.max(1, Math.round(Number(params.maxViolations) || 3))),
        showScoreToStudent: Boolean(params.showScoreToStudent),
        active: true,
        questionCount: 0,
        tokenHash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'exams', id, 'secrets', 'config'), {
        token,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'exams', id, 'grading', 'keys'), {
        answers: {},
        updatedAt: serverTimestamp(),
      });
      created++;
      batchExamCount++;

      if (batchExamCount >= 5) {
        await batch.commit();
        batch = writeBatch(db);
        batchExamCount = 0;
      }
    }

    if (batchExamCount > 0) {
      await batch.commit();
    }
    return { created, skipped };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'exams-kurikulum-merdeka-batch');
  }
}

export async function adminDuplicateExamToSession(
  sourceExam: ExamAdmin,
  sessionInput: {
    title?: string;
    gradeLevel?: 'VII' | 'VIII' | 'IX' | 'SEMUA';
    sessionId?: string;
    sessionName: string;
    sessionDate?: string;
    startTime?: string;
    endTime?: string;
    room?: string;
    durationMinutes?: number;
  }
): Promise<string> {
  const id = generateId('exam');
  const token = generateTokenCode();
  const tokenHash = await sha256Hex(`${id}:${token}`);
  const batch = writeBatch(db);

  batch.set(doc(db, 'exams', id), {
    id,
    title: (sessionInput.title || sourceExam.title).trim().slice(0, 120),
    subject: sourceExam.subject.trim().slice(0, 80),
    ...buildOptionalExamFields({
      subjectCode: sourceExam.subjectCode,
      sessionId: sessionInput.sessionId,
      sessionName: sessionInput.sessionName,
      sessionDate: sessionInput.sessionDate,
      startTime: sessionInput.startTime,
      endTime: sessionInput.endTime,
      room: sessionInput.room,
    }),
    gradeLevel: sessionInput.gradeLevel ?? sourceExam.gradeLevel,
    durationMinutes: Math.min(
      180,
      Math.max(5, Math.round(Number(sessionInput.durationMinutes ?? sourceExam.durationMinutes) || 45))
    ),
    maxViolations: Math.min(10, Math.max(1, Math.round(Number(sourceExam.maxViolations) || 3))),
    showScoreToStudent: sourceExam.showScoreToStudent,
    active: true,
    questionCount: sourceExam.questions.length,
    tokenHash,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'exams', id, 'secrets', 'config'), {
    token,
    updatedAt: serverTimestamp(),
  });

  const keysMap: Record<
    string,
    { type: QuestionType; correctIndex: number; essayRubric: string; points: number }
  > = {};
  const questionPayloads = sourceExam.questions.map((q, idx) => {
    const newQId = generateId('q');
    const cleanImg =
      typeof q.imageUrl === 'string' && q.imageUrl.trim() && q.imageUrl.trim().length <= 400000
        ? q.imageUrl.trim()
        : undefined;
    keysMap[newQId] = {
      type: q.type,
      correctIndex: q.correctIndex,
      essayRubric: q.essayRubric ?? '',
      points: Math.min(100, Math.max(1, Math.round(Number(q.points) || (q.type === 'ESAI' ? 20 : 10)))),
    };
    return {
      newQId,
      docData: {
        id: newQId,
        type: q.type,
        prompt: q.prompt,
        options: q.type === 'ESAI' ? [] : q.options,
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        points: keysMap[newQId].points,
        order: idx,
      },
    };
  });

  // Commit exam + secrets + grading keys + first batch of questions atomically
  const FIRST_CHUNK = 10;
  questionPayloads.slice(0, FIRST_CHUNK).forEach(({ newQId, docData }) => {
    batch.set(doc(db, 'exams', id, 'questions', newQId), docData);
  });
  batch.set(doc(db, 'exams', id, 'grading', 'keys'), {
    answers: keysMap,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    for (let i = FIRST_CHUNK; i < questionPayloads.length; i += 10) {
      const chunkBatch = writeBatch(db);
      questionPayloads.slice(i, i + 10).forEach(({ newQId, docData }) => {
        chunkBatch.set(doc(db, 'exams', id, 'questions', newQId), docData);
      });
      await chunkBatch.commit();
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `exams/${id}`);
  }
}

export async function adminUpdateExam(
  exam: ExamAdmin,
  patch: Partial<ExamAdmin> & { rotateToken?: boolean }
): Promise<void> {
  const nextToken = patch.rotateToken ? generateTokenCode() : exam.token;
  const tokenHash = await sha256Hex(`${exam.id}:${nextToken.toUpperCase()}`);
  const batch = writeBatch(db);
  batch.update(doc(db, 'exams', exam.id), {
    title: (patch.title ?? exam.title).trim().slice(0, 120),
    subject: (patch.subject ?? exam.subject).trim().slice(0, 80),
    ...buildOptionalExamFields({
      subjectCode: patch.subjectCode !== undefined ? patch.subjectCode : exam.subjectCode,
      sessionId: patch.sessionId !== undefined ? patch.sessionId : exam.sessionId,
      sessionName: patch.sessionName !== undefined ? patch.sessionName : exam.sessionName,
      sessionDate: patch.sessionDate !== undefined ? patch.sessionDate : exam.sessionDate,
      startTime: patch.startTime !== undefined ? patch.startTime : exam.startTime,
      endTime: patch.endTime !== undefined ? patch.endTime : exam.endTime,
      room: patch.room !== undefined ? patch.room : exam.room,
    }),
    gradeLevel: patch.gradeLevel ?? exam.gradeLevel,
    durationMinutes: Math.min(
      180,
      Math.max(5, Math.round(Number(patch.durationMinutes ?? exam.durationMinutes) || 45))
    ),
    maxViolations: Math.min(
      10,
      Math.max(1, Math.round(Number(patch.maxViolations ?? exam.maxViolations) || 3))
    ),
    showScoreToStudent:
      typeof patch.showScoreToStudent === 'boolean'
        ? patch.showScoreToStudent
        : exam.showScoreToStudent,
    active: typeof patch.active === 'boolean' ? patch.active : exam.active,
    questionCount: exam.questions.length,
    tokenHash,
    updatedAt: serverTimestamp(),
  });
  if (patch.rotateToken) {
    batch.set(doc(db, 'exams', exam.id, 'secrets', 'config'), {
      token: nextToken,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `exams/${exam.id}`);
  }
}

export async function adminDeleteExam(examId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'exams', examId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `exams/${examId}`);
  }
}

export async function adminSaveQuestion(
  exam: ExamAdmin,
  questionId: string | null,
  input: {
    type: QuestionType;
    prompt: string;
    options: string[];
    correctIndex: number;
    essayRubric?: string;
    points?: number;
    imageUrl?: string;
  }
): Promise<void> {
  const qId = questionId || generateId('q');
  const qType: QuestionType = input.type === 'ESAI' ? 'ESAI' : 'PG';
  const points = Math.min(100, Math.max(1, Math.round(Number(input.points) || (qType === 'ESAI' ? 20 : 10))));
  const order = questionId
    ? Math.max(0, exam.questions.findIndex((q) => q.id === questionId))
    : exam.questions.length;
  const cleanImg =
    typeof input.imageUrl === 'string' && input.imageUrl.trim() ? input.imageUrl.trim() : undefined;

  if (cleanImg) {
    if (cleanImg.length > 400000) {
      throw new Error('Ukuran gambar terlalu besar untuk disimpan. Pilih gambar yang lebih kecil.');
    }
    const validFormat =
      /^https:\/\/[^\s]+$/i.test(cleanImg) ||
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(cleanImg);
    if (!validFormat) {
      throw new Error('URL atau format gambar tidak valid. Gunakan https:// atau unggah PNG/JPG/WebP/GIF.');
    }
  }

  const keySnap = await getDoc(doc(db, 'exams', exam.id, 'grading', 'keys'));
  const currentKeys = { ...(keySnap.data()?.answers ?? {}) } as Record<string, unknown>;
  currentKeys[qId] = {
    type: qType,
    correctIndex: qType === 'ESAI' ? 0 : input.correctIndex,
    essayRubric: qType === 'ESAI' ? (input.essayRubric ?? '').trim().slice(0, 1000) : '',
    points,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'exams', exam.id, 'questions', qId), {
    id: qId,
    type: qType,
    prompt: input.prompt.trim().slice(0, 2000),
    options: qType === 'ESAI' ? [] : input.options.map((o) => o.trim().slice(0, 400)),
    ...(cleanImg ? { imageUrl: cleanImg } : {}),
    points,
    order,
  });
  batch.set(doc(db, 'exams', exam.id, 'grading', 'keys'), {
    answers: currentKeys,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'exams', exam.id), {
    questionCount: questionId ? exam.questions.length : exam.questions.length + 1,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `exams/${exam.id}/questions/${qId}`);
  }
}

export async function adminDeleteQuestion(exam: ExamAdmin, qId: string): Promise<void> {
  const keySnap = await getDoc(doc(db, 'exams', exam.id, 'grading', 'keys'));
  const currentKeys = { ...(keySnap.data()?.answers ?? {}) } as Record<string, unknown>;
  delete currentKeys[qId];

  const batch = writeBatch(db);
  batch.delete(doc(db, 'exams', exam.id, 'questions', qId));
  batch.set(doc(db, 'exams', exam.id, 'grading', 'keys'), {
    answers: currentKeys,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'exams', exam.id), {
    questionCount: Math.max(0, exam.questions.length - 1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `exams/${exam.id}/questions/${qId}`);
  }
}

export async function adminImportQuestions(
  exam: ExamAdmin,
  drafts: ParsedQuestionDraft[]
): Promise<number> {
  const remainingSlots = Math.max(0, 200 - exam.questions.length);
  if (remainingSlots === 0) {
    throw new Error('Bank soal untuk ujian ini sudah mencapai batas maksimal 200 soal.');
  }

  const keySnap = await getDoc(doc(db, 'exams', exam.id, 'grading', 'keys'));
  const currentKeys = { ...(keySnap.data()?.answers ?? {}) } as Record<string, unknown>;

  let order = exam.questions.length;
  const items: Array<{ qId: string; docData: Record<string, unknown>; hasImage: boolean }> = [];

  for (const d of drafts.slice(0, Math.min(150, remainingSlots))) {
    if (!d.prompt.trim()) continue;
    if (Object.keys(currentKeys).length >= 200) break;

    const qId = generateId('q');
    const qType: QuestionType = d.type === 'ESAI' ? 'ESAI' : 'PG';
    const points = Math.min(
      100,
      Math.max(1, Math.round(Number(d.points) || (qType === 'ESAI' ? 20 : 10)))
    );
    const rawImg =
      typeof d.imageUrl === 'string'
        ? d.imageUrl.trim().startsWith('data:')
          ? d.imageUrl.replace(/\s+/g, '')
          : d.imageUrl.trim()
        : '';
    const validImg =
      rawImg &&
      rawImg.length <= 400000 &&
      (/^https:\/\/[^\s]+$/i.test(rawImg) ||
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(rawImg))
        ? rawImg
        : undefined;

    const normalizedOptions =
      qType === 'ESAI'
        ? []
        : [0, 1, 2, 3].map((idx) => {
            const raw = (d.options?.[idx] ?? '').trim().slice(0, 400);
            return raw || `Pilihan ${['A', 'B', 'C', 'D'][idx]}`;
          });
    const safeCorrectIndex =
      qType === 'ESAI'
        ? 0
        : Math.min(3, Math.max(0, Math.round(Number(d.correctIndex) || 0)));

    items.push({
      qId,
      hasImage: Boolean(validImg),
      docData: {
        id: qId,
        type: qType,
        prompt: d.prompt.trim().slice(0, 2000),
        options: normalizedOptions,
        ...(validImg ? { imageUrl: validImg } : {}),
        points,
        order: order++,
      },
    });
    currentKeys[qId] = {
      type: qType,
      correctIndex: safeCorrectIndex,
      essayRubric: qType === 'ESAI' ? (d.essayRubric ?? '').trim().slice(0, 1000) : '',
      points,
    };
  }

  if (items.length === 0) return 0;

  try {
    const hasAnyImage = items.some((it) => it.hasImage);
    const CHUNK_SIZE = hasAnyImage ? 5 : 10;
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = items.slice(i, i + CHUNK_SIZE);
      for (const item of slice) {
        batch.set(doc(db, 'exams', exam.id, 'questions', item.qId), item.docData);
      }
      const isLastChunk = i + CHUNK_SIZE >= items.length;
      if (isLastChunk) {
        batch.set(doc(db, 'exams', exam.id, 'grading', 'keys'), {
          answers: currentKeys,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'exams', exam.id), {
          questionCount: Math.min(200, exam.questions.length + items.length),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return items.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `exams/${exam.id}/questions`);
  }
}

export async function adminAttemptAction(
  attempt: ExamAttempt,
  exam: ExamAdmin,
  action: 'unlock' | 'reset' | 'force_submit'
): Promise<void> {
  const attemptRef = doc(db, 'attempts', attempt.id);
  try {
    if (action === 'reset') {
      await deleteDoc(attemptRef);
      return;
    }
    if (action === 'unlock') {
      await updateDoc(attemptRef, {
        status: 'SEDANG_UJIAN',
        maxViolations: Math.max(exam.maxViolations, attempt.tabViolations + 2),
        violationLogs: [
          ...attempt.violationLogs.slice(-45),
          {
            id: generateId('vio'),
            timestamp: new Date().toISOString(),
            type: 'TAB_SWITCH',
            detail: 'Pengawas membuka kunci ujian siswa',
          },
        ],
        updatedAt: serverTimestamp(),
      });
      return;
    }
    if (action === 'force_submit') {
      let pgCorrect = 0;
      let earned = 0;
      let totalMax = 0;
      let hasEssay = false;
      for (const q of exam.questions) {
        const pts = q.points || (q.type === 'ESAI' ? 20 : 10);
        totalMax += pts;
        if (q.type === 'ESAI') {
          hasEssay = true;
          const g = attempt.essayScores?.[q.id];
          if (g) earned += Math.min(pts, Math.max(0, g.score));
        } else if (attempt.answers[q.id] === q.correctIndex) {
          pgCorrect++;
          earned += pts;
        }
      }
      const score = totalMax > 0 ? Math.round((earned / totalMax) * 100) : 0;
      await updateDoc(attemptRef, {
        status: 'SELESAI',
        submittedAt: serverTimestamp(),
        score,
        correctCount: pgCorrect,
        gradingStatus: hasEssay ? 'MENUNGGU_KOREKSI' : 'OTOMATIS',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attempts/${attempt.id}`);
  }
}

export async function adminGradeAttemptEssays(
  attempt: ExamAttempt,
  exam: ExamAdmin,
  grades: Record<string, { score: number; feedback: string }>
): Promise<void> {
  let pgCorrect = 0;
  let earned = 0;
  let totalMax = 0;
  const nextEssayScores: Record<string, EssayGradeEntry> = { ...attempt.essayScores };

  for (const q of exam.questions) {
    const pts = q.points || (q.type === 'ESAI' ? 20 : 10);
    totalMax += pts;
    if (q.type === 'ESAI') {
      const entry = grades[q.id];
      const val = entry ? Math.min(pts, Math.max(0, Math.round(entry.score))) : 0;
      nextEssayScores[q.id] = {
        score: val,
        feedback: entry?.feedback?.trim().slice(0, 500) ?? '',
      };
      earned += val;
    } else if (attempt.answers[q.id] === q.correctIndex) {
      pgCorrect++;
      earned += pts;
    }
  }

  const score = totalMax > 0 ? Math.round((earned / totalMax) * 100) : 0;

  try {
    await updateDoc(doc(db, 'attempts', attempt.id), {
      essayScores: nextEssayScores,
      score,
      correctCount: pgCorrect,
      gradingStatus: 'SELESAI_DIKOREKSI',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attempts/${attempt.id}`);
  }
}
