export type SubjectCategory =
  | 'WAJIB'
  | 'AGAMA'
  | 'SENI_PRAKARYA'
  | 'MULOK_PILIHAN';

export interface KurikulumMerdekaSubject {
  code: string;
  name: string;
  shortName: string;
  category: SubjectCategory;
  categoryLabel: string;
  defaultDuration: number;
}

export const KURIKULUM_MERDEKA_CATEGORIES: Array<{
  id: SubjectCategory;
  label: string;
}> = [
  { id: 'WAJIB', label: 'Mata Pelajaran Wajib Umum (Fase D)' },
  { id: 'AGAMA', label: 'Pendidikan Agama dan Budi Pekerti' },
  { id: 'SENI_PRAKARYA', label: 'Seni Budaya dan Prakarya' },
  { id: 'MULOK_PILIHAN', label: 'Muatan Lokal & Pilihan' },
];

export const KURIKULUM_MERDEKA_SMP_SUBJECTS: KurikulumMerdekaSubject[] = [
  // Mata Pelajaran Wajib Umum (Fase D SMP/MTs)
  {
    code: 'PPKN',
    name: 'Pendidikan Pancasila',
    shortName: 'Pend. Pancasila',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 60,
  },
  {
    code: 'BIN',
    name: 'Bahasa Indonesia',
    shortName: 'B. Indonesia',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 90,
  },
  {
    code: 'MTK',
    name: 'Matematika',
    shortName: 'Matematika',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 90,
  },
  {
    code: 'IPA',
    name: 'Ilmu Pengetahuan Alam (IPA)',
    shortName: 'IPA',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 75,
  },
  {
    code: 'IPS',
    name: 'Ilmu Pengetahuan Sosial (IPS)',
    shortName: 'IPS',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 75,
  },
  {
    code: 'ING',
    name: 'Bahasa Inggris',
    shortName: 'B. Inggris',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 75,
  },
  {
    code: 'PJOK',
    name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
    shortName: 'PJOK',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 60,
  },
  {
    code: 'INF',
    name: 'Informatika',
    shortName: 'Informatika',
    category: 'WAJIB',
    categoryLabel: 'Wajib Umum',
    defaultDuration: 60,
  },

  // Pendidikan Agama dan Budi Pekerti
  {
    code: 'PAI',
    name: 'Pendidikan Agama Islam dan Budi Pekerti',
    shortName: 'PAI & BP',
    category: 'AGAMA',
    categoryLabel: 'Pendidikan Agama',
    defaultDuration: 60,
  },
  {
    code: 'PAK',
    name: 'Pendidikan Agama Kristen dan Budi Pekerti',
    shortName: 'PAK & BP',
    category: 'AGAMA',
    categoryLabel: 'Pendidikan Agama',
    defaultDuration: 60,
  },
  {
    code: 'PAKAT',
    name: 'Pendidikan Agama Katolik dan Budi Pekerti',
    shortName: 'PA Katolik & BP',
    category: 'AGAMA',
    categoryLabel: 'Pendidikan Agama',
    defaultDuration: 60,
  },
  {
    code: 'PAH',
    name: 'Pendidikan Agama Hindu dan Budi Pekerti',
    shortName: 'PA Hindu & BP',
    category: 'AGAMA',
    categoryLabel: 'Pendidikan Agama',
    defaultDuration: 60,
  },
  {
    code: 'PAB',
    name: 'Pendidikan Agama Buddha dan Budi Pekerti',
    shortName: 'PA Buddha & BP',
    category: 'AGAMA',
    categoryLabel: 'Pendidikan Agama',
    defaultDuration: 60,
  },
  {
    code: 'PAKH',
    name: 'Pendidikan Agama Khonghucu dan Budi Pekerti',
    shortName: 'PA Khonghucu & BP',
    category: 'AGAMA',
    categoryLabel: 'Pendidikan Agama',
    defaultDuration: 60,
  },

  // Seni Budaya dan Prakarya (Pilihan Satuan Pendidikan)
  {
    code: 'SMK',
    name: 'Seni Musik',
    shortName: 'Seni Musik',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },
  {
    code: 'SRP',
    name: 'Seni Rupa',
    shortName: 'Seni Rupa',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },
  {
    code: 'STR',
    name: 'Seni Tari',
    shortName: 'Seni Tari',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },
  {
    code: 'STT',
    name: 'Seni Teater',
    shortName: 'Seni Teater',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },
  {
    code: 'PKJ',
    name: 'Prakarya: Kerajinan',
    shortName: 'Prakarya Kerajinan',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },
  {
    code: 'PRK',
    name: 'Prakarya: Rekayasa',
    shortName: 'Prakarya Rekayasa',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },
  {
    code: 'PBD',
    name: 'Prakarya: Budidaya',
    shortName: 'Prakarya Budidaya',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },
  {
    code: 'PGO',
    name: 'Prakarya: Pengolahan',
    shortName: 'Prakarya Pengolahan',
    category: 'SENI_PRAKARYA',
    categoryLabel: 'Seni & Prakarya',
    defaultDuration: 60,
  },

  // Muatan Lokal & Mata Pelajaran Pilihan
  {
    code: 'BDR',
    name: 'Bahasa Daerah (Muatan Lokal)',
    shortName: 'Bahasa Daerah',
    category: 'MULOK_PILIHAN',
    categoryLabel: 'Mulok & Pilihan',
    defaultDuration: 60,
  },
  {
    code: 'KKA',
    name: 'Koding dan Kecerdasan Artifisial (Pilihan)',
    shortName: 'Koding & KA',
    category: 'MULOK_PILIHAN',
    categoryLabel: 'Mulok & Pilihan',
    defaultDuration: 60,
  },
];

export interface SessionPreset {
  name: string;
  startTime: string;
  endTime: string;
  room: string;
  notes: string;
}

export const SESSION_PRESETS: SessionPreset[] = [
  {
    name: 'Sesi 1 (Pagi)',
    startTime: '07:30',
    endTime: '09:00',
    room: 'Lab Komputer 1 & 2',
    notes: 'Gelombang pertama sesi pagi',
  },
  {
    name: 'Sesi 2 (Siang)',
    startTime: '09:30',
    endTime: '11:00',
    room: 'Lab Komputer 1 & 2',
    notes: 'Gelombang kedua setelah istirahat',
  },
  {
    name: 'Sesi 3 (Akhir)',
    startTime: '11:30',
    endTime: '13:00',
    room: 'Lab Komputer 1 & 2',
    notes: 'Gelombang ketiga sesi siang',
  },
  {
    name: 'Sesi Susulan',
    startTime: '13:30',
    endTime: '15:00',
    room: 'Lab Komputer 1',
    notes: 'Sesi khusus peserta ujian susulan',
  },
];

export function findKurikulumMerdekaSubject(
  subjectNameOrCode: string
): KurikulumMerdekaSubject | undefined {
  const clean = subjectNameOrCode.trim().toLowerCase();
  return KURIKULUM_MERDEKA_SMP_SUBJECTS.find(
    (s) => s.code.toLowerCase() === clean || s.name.toLowerCase() === clean
  );
}
