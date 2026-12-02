import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ExamAdmin,
  ExamAttempt,
  ExamPublic,
  QuestionAdmin,
  QuestionPublic,
  Student,
  StudentPublic,
} from '../src/types.ts';

interface DatabaseSchema {
  adminAuthHash: string | null;
  students: Student[];
  exams: ExamAdmin[];
  attempts: ExamAttempt[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'exam-db.json');

const SEED_STUDENTS: Student[] = [
  {
    id: 'stu-01',
    nisn: '0094812001',
    nama: 'Ahmad Fauzan Pratama',
    kelas: 'IX A',
    ruang: 'Lab Komputer 1',
    jenisKelamin: 'L',
    pin: '123456',
  },
  {
    id: 'stu-02',
    nisn: '0094812002',
    nama: 'Siti Rahmawati',
    kelas: 'IX A',
    ruang: 'Lab Komputer 1',
    jenisKelamin: 'P',
    pin: '123456',
  },
  {
    id: 'stu-03',
    nisn: '0094812003',
    nama: 'Budi Santoso',
    kelas: 'IX A',
    ruang: 'Lab Komputer 1',
    jenisKelamin: 'L',
    pin: '123456',
  },
  {
    id: 'stu-04',
    nisn: '0094812004',
    nama: 'Dewi Lestari',
    kelas: 'IX B',
    ruang: 'Lab Komputer 2',
    jenisKelamin: 'P',
    pin: '123456',
  },
  {
    id: 'stu-05',
    nisn: '0094812005',
    nama: 'Rizky Ramadhan',
    kelas: 'IX B',
    ruang: 'Lab Komputer 2',
    jenisKelamin: 'L',
    pin: '123456',
  },
  {
    id: 'stu-06',
    nisn: '0094812006',
    nama: 'Nadia Putri Aulia',
    kelas: 'IX B',
    ruang: 'Lab Komputer 2',
    jenisKelamin: 'P',
    pin: '123456',
  },
  {
    id: 'stu-07',
    nisn: '0103724011',
    nama: 'Fajar Nugroho',
    kelas: 'VIII A',
    ruang: 'Lab Komputer 1',
    jenisKelamin: 'L',
    pin: '123456',
  },
  {
    id: 'stu-08',
    nisn: '0115918022',
    nama: 'Intan Permata Sari',
    kelas: 'VII A',
    ruang: 'Lab Komputer 2',
    jenisKelamin: 'P',
    pin: '123456',
  },
];

const SEED_EXAMS: ExamAdmin[] = [
  {
    id: 'exam-mtk-9',
    title: 'Ujian Sekolah Matematika',
    subject: 'Matematika',
    gradeLevel: 'IX',
    durationMinutes: 45,
    maxViolations: 3,
    showScoreToStudent: true,
    active: true,
    token: 'MTK2026',
    questionCount: 10,
    questions: [
      {
        id: 'mtk-q1',
        type: 'PG',
        prompt: 'Hasil dari (-12) + 20 × 4 - (-6) : 3 adalah ....',
        options: ['70', '66', '34', '-26'],
        correctIndex: 0,
        points: 10,
      },
      {
        id: 'mtk-q2',
        type: 'PG',
        prompt: 'Sebuah persegi panjang memiliki panjang (3x + 2) cm dan lebar (x + 4) cm. Jika kelilingnya 52 cm, maka luas persegi panjang tersebut adalah ....',
        options: ['144 cm²', '153 cm²', '160 cm²', '180 cm²'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'mtk-q3',
        type: 'PG',
        prompt: 'Perbandingan uang Andi dan Budi adalah 3 : 5. Jika selisih uang mereka Rp24.000,00, maka jumlah uang keduanya adalah ....',
        options: ['Rp72.000,00', 'Rp84.000,00', 'Rp96.000,00', 'Rp120.000,00'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'mtk-q4',
        type: 'PG',
        prompt: 'Sebuah tangga dengan panjang 13 meter disandarkan pada dinding vertikal. Jika jarak ujung bawah tangga ke dinding 5 meter, tinggi dinding yang dicapai tangga adalah ....',
        options: ['8 meter', '10 meter', '12 meter', '14 meter'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'mtk-q5',
        type: 'PG',
        prompt: 'Gradien garis yang melalui titik A(2, -3) dan titik B(6, 5) adalah ....',
        options: ['-2', '-1/2', '1/2', '2'],
        correctIndex: 3,
        points: 10,
      },
      {
        id: 'mtk-q6',
        type: 'PG',
        prompt: 'Sebuah tabung memiliki jari-jari alas 7 cm dan tinggi 10 cm (π = 22/7). Volume tabung tersebut adalah ....',
        options: ['440 cm³', '770 cm³', '1.540 cm³', '3.080 cm³'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'mtk-q7',
        type: 'PG',
        prompt: 'Nilai ulangan Matematika 8 siswa adalah: 7, 8, 6, 9, 8, 7, 10, 9. Rata-rata (mean) nilai ulangan tersebut adalah ....',
        options: ['7,5', '8,0', '8,25', '8,5'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'mtk-q8',
        type: 'PG',
        prompt: 'Dalam pelemparan sebuah dadu bermata enam sebanyak satu kali, peluang munculnya mata dadu bilangan prima adalah ....',
        options: ['1/6', '1/3', '1/2', '2/3'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'mtk-q9',
        type: 'PG',
        prompt: 'Penyelesaian dari sistem persamaan 2x + y = 11 dan x - y = 4 adalah (x, y). Nilai dari 3x + 2y adalah ....',
        options: ['15', '17', '19', '21'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'mtk-q10',
        type: 'PG',
        prompt: 'Diketahui barisan aritmetika: 4, 9, 14, 19, ... Suku ke-15 dari barisan tersebut adalah ....',
        options: ['69', '74', '79', '84'],
        correctIndex: 1,
        points: 10,
      },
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
    active: true,
    token: 'BIN2026',
    questionCount: 9,
    questions: [
      {
        id: 'bin-q1',
        type: 'PG',
        prompt: 'Bacalah kalimat berikut: "Para siswa-siswa kelas IX diharapkan segera memasuki ruang laboratorium komputer sebelum bel berbunyi." Perbaikan kalimat efektif yang tepat adalah ....',
        options: [
          'Menghilangkan kata "segera"',
          'Menghilangkan kata "para" atau mengubah "siswa-siswa" menjadi "siswa"',
          'Mengubah kata "diharapkan" menjadi "diharuskan sekali"',
          'Menambahkan kata "semuanya" setelah kata "kelas IX"',
        ],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'bin-q2',
        type: 'PG',
        prompt: 'Teks yang bertujuan meyakinkan pembaca terhadap suatu pendapat disertai alasan dan bukti logis disebut teks ....',
        options: ['Narasi', 'Deskripsi', 'Argumentasi', 'Prosedur'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'bin-q3',
        type: 'PG',
        prompt: '"Angin malam berbisik lirih membelai dedaunan di halaman sekolah." Kalimat tersebut menggunakan majas ....',
        options: ['Hiperbola', 'Personifikasi', 'Metafora', 'Simile'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'bin-q4',
        type: 'PG',
        prompt: 'Penulisan kata baku yang tepat sesuai KBBI adalah ....',
        options: [
          'apotik, ijasah, aktifitas',
          'apotek, ijazah, aktivitas',
          'apotek, ijasah, aktifitas',
          'apotik, ijazah, aktivitas',
        ],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'bin-q5',
        type: 'PG',
        prompt: 'Bagian struktur teks tanggapan yang berisi penilaian berupa pujian atau kritik terhadap suatu karya disebut ....',
        options: ['Konteks', 'Deskripsi', 'Evaluasi', 'Orientasi'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'bin-q6',
        type: 'PG',
        prompt: 'Ide pokok suatu paragraf biasanya ditemukan pada ....',
        options: [
          'Kalimat penjelas',
          'Kalimat utama',
          'Judul bacaan saja',
          'Keterangan waktu',
        ],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'bin-q7',
        type: 'PG',
        prompt: 'Penulisan alamat surat resmi yang sesuai dengan EYD adalah ....',
        options: [
          'Kepada Yth. Bapak Kepala SMP Nusantara',
          'Yth. Kepala SMP Nusantara',
          'Yth. Bapak/Ibu Kepala SMP Nusantara.',
          'Kepada Yth: Kepala SMP Nusantara',
        ],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'bin-q8',
        type: 'PG',
        prompt: 'Sinonim dari kata "inovatif" dalam kalimat "Siswa SMP didorong berpikir inovatif" adalah ....',
        options: ['Kaku', 'Membaharui / kreatif', 'Meniru', 'Konservatif'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'bin-q9',
        type: 'ESAI',
        prompt: 'Tuliskan satu paragraf singkat (3–4 kalimat) bertema pentingnya budaya membaca di perpustakaan sekolah dengan menggunakan kalimat efektif dan ejaan yang baku!',
        options: [],
        correctIndex: 0,
        essayRubric: 'Paragraf koheren 3-4 kalimat, tema budaya membaca, ejaan & kalimat efektif sesuai EYD.',
        points: 20,
      },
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
    active: true,
    token: 'IPA2026',
    questionCount: 9,
    questions: [
      {
        id: 'ipa-q1',
        type: 'PG',
        prompt: 'Sebuah benda bermassa 4 kg didorong dengan gaya sebesar 20 N di atas lantai licin. Percepatan yang dialami benda tersebut adalah ....',
        options: ['0,2 m/s²', '4 m/s²', '5 m/s²', '80 m/s²'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'ipa-q2',
        type: 'PG',
        prompt: 'Organel sel tumbuhan yang berperan langsung dalam proses fotosintesis karena mengandung klorofil adalah ....',
        options: ['Mitokondria', 'Kloroplas', 'Ribosom', 'Vakuola'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'ipa-q3',
        type: 'PG',
        prompt: 'Sebuah lampu memiliki hambatan 12 Ohm dan dihubungkan pada tegangan 24 Volt. Kuat arus listrik yang mengalir melalui lampu tersebut adalah ....',
        options: ['0,5 A', '2 A', '12 A', '288 A'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'ipa-q4',
        type: 'PG',
        prompt: 'Perubahan wujud zat dari gas langsung menjadi padat, seperti terbentuknya salju atau embun beku, disebut ....',
        options: ['Menyublim', 'Mengembun', 'Mengkristal (deposisi)', 'Membeku'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'ipa-q5',
        type: 'PG',
        prompt: 'Bagian jantung manusia yang berfungsi memompa darah kaya oksigen ke seluruh tubuh adalah ....',
        options: ['Serambi kanan', 'Bilik kanan', 'Serambi kiri', 'Bilik kiri'],
        correctIndex: 3,
        points: 10,
      },
      {
        id: 'ipa-q6',
        type: 'PG',
        prompt: 'Jika dua buah hambatan masing-masing 4 Ohm dan 6 Ohm dirangkai secara seri, maka hambatan penggantinya adalah ....',
        options: ['2,4 Ohm', '5 Ohm', '10 Ohm', '24 Ohm'],
        correctIndex: 2,
        points: 10,
      },
      {
        id: 'ipa-q7',
        type: 'PG',
        prompt: 'Dalam sistem tata surya, planet yang dikenal memiliki cincin paling jelas dan tersusun dari es serta batuan adalah ....',
        options: ['Jupiter', 'Saturnus', 'Uranus', 'Neptunus'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'ipa-q8',
        type: 'PG',
        prompt: 'Simbiosis antara tanaman anggrek yang menempel pada batang pohon mangga tanpa merugikan pohon mangga disebut simbiosis ....',
        options: ['Mutualisme', 'Komensalisme', 'Parasitisme', 'Amensalisme'],
        correctIndex: 1,
        points: 10,
      },
      {
        id: 'ipa-q9',
        type: 'ESAI',
        prompt: 'Jelaskan mengapa kabel jaringan listrik di tepi jalan dipasang agak kendur pada siang hari!',
        options: [],
        correctIndex: 0,
        essayRubric: 'Agar saat malam hari atau suhu dingin kabel tidak putus ketika mengalami penyusutan.',
        points: 20,
      },
    ],
  },
];

let cache: DatabaseSchema | null = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function normalizeQuestion(q: QuestionAdmin): QuestionAdmin {
  const type = q.type === 'ESAI' ? 'ESAI' : 'PG';
  return {
    ...q,
    type,
    options: Array.isArray(q.options) ? q.options : [],
    correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
    essayRubric: typeof q.essayRubric === 'string' ? q.essayRubric : '',
    points: typeof q.points === 'number' && q.points > 0 ? q.points : type === 'ESAI' ? 20 : 10,
  };
}

function normalizeAttempt(a: ExamAttempt): ExamAttempt {
  return {
    ...a,
    essayScores: a.essayScores && typeof a.essayScores === 'object' ? a.essayScores : {},
    gradingStatus: a.gradingStatus ?? 'OTOMATIS',
  };
}

export function loadDb(): DatabaseSchema {
  if (cache) return cache;
  ensureDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      const exams = (Array.isArray(parsed.exams) ? parsed.exams : SEED_EXAMS).map((ex) => ({
        ...ex,
        questions: Array.isArray(ex.questions) ? ex.questions.map(normalizeQuestion) : [],
      }));
      const attempts = (Array.isArray(parsed.attempts) ? parsed.attempts : []).map(normalizeAttempt);
      cache = {
        adminAuthHash: parsed.adminAuthHash ?? null,
        students: Array.isArray(parsed.students) ? parsed.students : SEED_STUDENTS,
        exams,
        attempts,
      };
      return cache;
    } catch {
      // Fallback to seed if corrupted
    }
  }

  cache = {
    adminAuthHash: null,
    students: structuredClone(SEED_STUDENTS),
    exams: structuredClone(SEED_EXAMS),
    attempts: [],
  };
  saveDb(cache);
  return cache;
}

export function saveDb(db: DatabaseSchema): void {
  ensureDir();
  cache = db;
  const tempFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempFile, DB_FILE);
}

export function toStudentPublic(s: Student): StudentPublic {
  return {
    id: s.id,
    nisn: s.nisn,
    nama: s.nama,
    kelas: s.kelas,
    ruang: s.ruang,
    jenisKelamin: s.jenisKelamin,
  };
}

export function toExamPublic(e: ExamAdmin): ExamPublic {
  return {
    id: e.id,
    title: e.title,
    subject: e.subject,
    gradeLevel: e.gradeLevel,
    durationMinutes: e.durationMinutes,
    maxViolations: e.maxViolations,
    showScoreToStudent: e.showScoreToStudent,
    active: e.active,
    questionCount: e.questions.length,
  };
}

export function stripQuestionAnswer(q: QuestionAdmin): QuestionPublic {
  return {
    id: q.id,
    type: q.type === 'ESAI' ? 'ESAI' : 'PG',
    prompt: q.prompt,
    options: q.type === 'ESAI' ? [] : q.options,
    points: q.points || (q.type === 'ESAI' ? 20 : 10),
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function verifyEnvPasscode(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function generateTokenCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}
