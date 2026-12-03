import type {
  ParsedQuestionDraft,
  ParsedStudentDraft,
  ParsedTeacherDraft,
} from './types';
import {
  buildQuestionTemplateXlsxBytes,
  buildStudentTemplateXlsxBytes,
  buildTeacherTemplateXlsxBytes,
  parseQuestionFileClient,
  parseStudentRosterFileClient,
  parseTeacherRosterFileClient,
  triggerBytesDownload,
} from './utils/clientSpreadsheet';

const CLIENT_FALLBACK_EXTS = new Set(['xlsx', 'xls', 'docx', 'doc', 'csv', 'txt']);
const SERVER_MAX_SAFE_BYTES = 3.5 * 1024 * 1024;

function getFileExt(filename: string): string {
  return filename.split('.').pop()?.toLowerCase() ?? '';
}

export const api = {
  parseQuestionFile: async (
    file: File
  ): Promise<{ questions: ParsedQuestionDraft[] }> => {
    const ext = getFileExt(file.name);
    const canFallbackClient = CLIENT_FALLBACK_EXTS.has(ext);

    if (canFallbackClient && file.size > SERVER_MAX_SAFE_BYTES) {
      const questions = await parseQuestionFileClient(file);
      if (questions.length === 0) {
        throw new Error(
          'Tidak ada soal yang terdeteksi dari file tersebut. Pastikan format penomoran soal (1., 2., A., B., C., D.) atau kolom Excel sudah sesuai.'
        );
      }
      return { questions };
    }

    let serverErrorMsg: string | null = null;
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/parse-questions', {
        method: 'POST',
        body: form,
      });
      const text = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (res.ok && parsed && Array.isArray(parsed.questions)) {
        return parsed as { questions: ParsedQuestionDraft[] };
      }

      if (res.status === 413) {
        serverErrorMsg =
          'Ukuran file melebihi batas unggah server (maksimal 4 MB). Perkecil gambar di dalam dokumen atau simpan ke .docx / .xlsx.';
      } else if (parsed && typeof parsed.error === 'string') {
        serverErrorMsg = parsed.error;
      } else {
        serverErrorMsg = `Gagal memproses file (${res.status}).`;
      }
    } catch {
      serverErrorMsg = 'Layanan server impor sedang tidak terjangkau.';
    }

    if (canFallbackClient) {
      try {
        const questions = await parseQuestionFileClient(file);
        if (questions.length > 0) {
          return { questions };
        }
      } catch {
        // Fall through to throw serverErrorMsg or client error
      }
    }

    throw new Error(
      serverErrorMsg ||
        'Tidak ada soal yang terdeteksi dari file tersebut. Pastikan format soal atau template Excel sudah sesuai.'
    );
  },

  downloadQuestionTemplate: async (): Promise<void> => {
    const bytes = buildQuestionTemplateXlsxBytes();
    triggerBytesDownload(bytes, 'template-soal-ujiansmp.xlsx');
  },

  parseStudentRosterFile: async (
    file: File
  ): Promise<{ students: ParsedStudentDraft[] }> => {
    const ext = getFileExt(file.name);
    const canFallbackClient = CLIENT_FALLBACK_EXTS.has(ext);

    if (canFallbackClient && file.size > SERVER_MAX_SAFE_BYTES) {
      const students = await parseStudentRosterFileClient(file);
      if (students.length === 0) {
        throw new Error(
          'Tidak ada data siswa yang terdeteksi. Pastikan setiap siswa memiliki NISN (6–15 digit angka) dan Nama.'
        );
      }
      return { students };
    }

    let serverErrorMsg: string | null = null;
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/parse-roster?type=students', {
        method: 'POST',
        body: form,
      });
      const text = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (res.ok && parsed && Array.isArray(parsed.students)) {
        return parsed as { students: ParsedStudentDraft[] };
      }

      if (res.status === 413) {
        serverErrorMsg =
          'Ukuran file melebihi batas unggah server (maksimal 4 MB). Bagi file menjadi beberapa bagian.';
      } else if (parsed && typeof parsed.error === 'string') {
        serverErrorMsg = parsed.error;
      } else {
        serverErrorMsg = `Gagal membaca file siswa (${res.status}).`;
      }
    } catch {
      serverErrorMsg = 'Layanan server impor sedang tidak terjangkau.';
    }

    if (canFallbackClient) {
      try {
        const students = await parseStudentRosterFileClient(file);
        if (students.length > 0) {
          return { students };
        }
      } catch {
        // Fall through
      }
    }

    throw new Error(
      serverErrorMsg ||
        'Tidak ada data siswa yang terdeteksi. Pastikan setiap siswa memiliki NISN (6–15 digit angka) dan Nama.'
    );
  },

  parseTeacherRosterFile: async (
    file: File
  ): Promise<{ teachers: ParsedTeacherDraft[] }> => {
    const ext = getFileExt(file.name);
    const canFallbackClient = CLIENT_FALLBACK_EXTS.has(ext);

    if (canFallbackClient && file.size > SERVER_MAX_SAFE_BYTES) {
      const teachers = await parseTeacherRosterFileClient(file);
      if (teachers.length === 0) {
        throw new Error(
          'Tidak ada data guru yang terdeteksi. Pastikan berisi daftar nama guru (tabel Excel/Word, daftar bernomor, atau satu nama per baris).'
        );
      }
      return { teachers };
    }

    let serverErrorMsg: string | null = null;
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/parse-roster?type=teachers', {
        method: 'POST',
        body: form,
      });
      const text = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (res.ok && parsed && Array.isArray(parsed.teachers)) {
        return parsed as { teachers: ParsedTeacherDraft[] };
      }

      if (res.status === 413) {
        serverErrorMsg =
          'Ukuran file melebihi batas unggah server (maksimal 4 MB). Bagi file menjadi beberapa bagian.';
      } else if (parsed && typeof parsed.error === 'string') {
        serverErrorMsg = parsed.error;
      } else {
        serverErrorMsg = `Gagal membaca file guru (${res.status}).`;
      }
    } catch {
      serverErrorMsg = 'Layanan server impor sedang tidak terjangkau.';
    }

    if (canFallbackClient) {
      try {
        const teachers = await parseTeacherRosterFileClient(file);
        if (teachers.length > 0) {
          return { teachers };
        }
      } catch {
        // Fall through
      }
    }

    throw new Error(
      serverErrorMsg ||
        'Tidak ada data guru yang terdeteksi. Pastikan berisi daftar nama guru.'
    );
  },

  downloadRosterTemplate: async (type: 'students' | 'teachers'): Promise<void> => {
    const bytes =
      type === 'teachers'
        ? buildTeacherTemplateXlsxBytes()
        : buildStudentTemplateXlsxBytes();
    triggerBytesDownload(
      bytes,
      `template-${type === 'teachers' ? 'guru' : 'siswa'}-ujiansmp.xlsx`
    );
  },
};

