import type { ParsedQuestionDraft } from './types';

export const api = {
  parseQuestionFile: async (
    file: File
  ): Promise<{ questions: ParsedQuestionDraft[] }> => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/parse-questions', {
      method: 'POST',
      body: form,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok) {
      if (res.status === 413) {
        throw new Error(
          'Ukuran file melebihi batas unggah server (maksimal 4 MB). Perkecil gambar di dalam dokumen Word atau bagi soal ke beberapa file.'
        );
      }
      throw new Error(
        typeof parsed.error === 'string'
          ? parsed.error
          : `Gagal memproses file (${res.status})`
      );
    }
    return parsed as { questions: ParsedQuestionDraft[] };
  },

  downloadQuestionTemplate: async (): Promise<void> => {
    const res = await fetch('/api/question-template');
    if (!res.ok) {
      throw new Error('Gagal mengunduh template Excel.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'template-soal-ujiansmp.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
};
