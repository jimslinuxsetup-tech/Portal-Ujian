import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CopyPlus,
  Download,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { api } from '../../api';
import {
  KURIKULUM_MERDEKA_CATEGORIES,
  KURIKULUM_MERDEKA_SMP_SUBJECTS,
} from '../../constants/kurikulumMerdeka';
import {
  adminCreateExam,
  adminDeleteExam,
  adminDeleteQuestion,
  adminDuplicateExamToSession,
  adminImportQuestions,
  adminSaveQuestion,
  adminUpdateExam,
} from '../../services/examFirestore';
import {
  compressImageFile,
  isValidQuestionImageUrl,
  optimizeExtractedImageUrl,
} from '../../utils/imageUtils';
import type {
  ExamAdmin,
  ExamSession,
  ParsedQuestionDraft,
  QuestionAdmin,
  QuestionType,
} from '../../types';

interface ExamsPanelProps {
  exams: ExamAdmin[];
  sessions: ExamSession[];
  initialSelectedId?: string;
  onRefresh: () => Promise<void>;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export const ExamsPanel: React.FC<ExamsPanelProps> = ({
  exams,
  sessions,
  initialSelectedId,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    initialSelectedId || exams[0]?.id || ''
  );
  useEffect(() => {
    if (initialSelectedId && exams.some((e) => e.id === initialSelectedId)) {
      setSelectedId(initialSelectedId);
    }
  }, [exams, initialSelectedId]);

  const [examSearch, setExamSearch] = useState('');
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');

  const [showExamModal, setShowExamModal] = useState(false);
  const [selectedKmCode, setSelectedKmCode] = useState<string>('MTK');
  const [newExamForm, setNewExamForm] = useState({
    title: 'Ujian Sekolah Matematika',
    subject: 'Matematika',
    subjectCode: 'MTK',
    gradeLevel: 'IX' as 'VII' | 'VIII' | 'IX' | 'SEMUA',
    sessionId: sessions[0]?.id ?? '',
    sessionName: sessions[0]?.name ?? 'Sesi 1 (Pagi)',
    sessionDate: sessions[0]?.date ?? new Date().toISOString().slice(0, 10),
    startTime: sessions[0]?.startTime ?? '07:30',
    endTime: sessions[0]?.endTime ?? '09:00',
    room: sessions[0]?.room ?? 'Lab Komputer 1 & 2',
    durationMinutes: 90,
    maxViolations: 3,
    showScoreToStudent: true,
  });

  const [showDuplicateSessionModal, setShowDuplicateSessionModal] = useState(false);
  const [dupForm, setDupForm] = useState({
    title: '',
    gradeLevel: 'IX' as 'VII' | 'VIII' | 'IX' | 'SEMUA',
    sessionId: '',
    sessionName: 'Sesi 2 (Siang)',
    sessionDate: new Date().toISOString().slice(0, 10),
    startTime: '09:30',
    endTime: '11:00',
    room: 'Lab Komputer 1 & 2',
    durationMinutes: 60,
  });

  const [showQModal, setShowQModal] = useState(false);
  const [editingQ, setEditingQ] = useState<QuestionAdmin | null>(null);
  const [qForm, setQForm] = useState<{
    type: QuestionType;
    prompt: string;
    options: string[];
    correctIndex: number;
    essayRubric: string;
    points: number;
    imageUrl: string;
  }>({
    type: 'PG',
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    essayRubric: '',
    points: 10,
    imageUrl: '',
  });
  const [compressingImg, setCompressingImg] = useState(false);
  const [showImgUrlInput, setShowImgUrlInput] = useState(false);
  const [previewImageSrc, setPreviewImageSrc] = useState<string | null>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [importingDrafts, setImportingDrafts] = useState(false);
  const [drafts, setDrafts] = useState<ParsedQuestionDraft[]>([]);
  const [importFilename, setImportFilename] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredExams = useMemo(() => {
    const q = examSearch.trim().toLowerCase();
    return exams.filter((ex) => {
      if (sessionFilter !== 'ALL') {
        const matchSession =
          ex.sessionId === sessionFilter ||
          (ex.sessionName &&
            sessions.find((s) => s.id === sessionFilter)?.name.toLowerCase() ===
              ex.sessionName.toLowerCase());
        if (!matchSession) return false;
      }
      if (!q) return true;
      return (
        ex.subject.toLowerCase().includes(q) ||
        ex.title.toLowerCase().includes(q) ||
        (ex.sessionName || '').toLowerCase().includes(q)
      );
    });
  }, [examSearch, exams, sessionFilter, sessions]);

  const currentExam = exams.find((e) => e.id === selectedId) || filteredExams[0] || exams[0] || null;

  const openNewExamModal = () => {
    const defaultSubj = KURIKULUM_MERDEKA_SMP_SUBJECTS.find((s) => s.code === 'MTK')!;
    const firstSes = sessions[0];
    setSelectedKmCode(defaultSubj.code);
    setNewExamForm({
      title: `Ujian Sekolah ${defaultSubj.shortName}`,
      subject: defaultSubj.name,
      subjectCode: defaultSubj.code,
      gradeLevel: 'IX',
      sessionId: firstSes?.id ?? '',
      sessionName: firstSes?.name ?? 'Sesi 1 (Pagi)',
      sessionDate: firstSes?.date ?? new Date().toISOString().slice(0, 10),
      startTime: firstSes?.startTime ?? '07:30',
      endTime: firstSes?.endTime ?? '09:00',
      room: firstSes?.room ?? 'Lab Komputer 1 & 2',
      durationMinutes: defaultSubj.defaultDuration,
      maxViolations: 3,
      showScoreToStudent: true,
    });
    setError(null);
    setShowExamModal(true);
  };

  const handleSelectKmSubject = (code: string) => {
    setSelectedKmCode(code);
    if (code === '__CUSTOM__') {
      setNewExamForm((f) => ({
        ...f,
        subject: '',
        subjectCode: '',
        title: '',
      }));
      return;
    }
    const subj = KURIKULUM_MERDEKA_SMP_SUBJECTS.find((s) => s.code === code);
    if (subj) {
      setNewExamForm((f) => ({
        ...f,
        subject: subj.name,
        subjectCode: subj.code,
        title: `Ujian Sekolah ${subj.shortName}`,
        durationMinutes: subj.defaultDuration,
      }));
    }
  };

  const handleSelectSessionInNewExam = (sessionId: string) => {
    const ses = sessions.find((s) => s.id === sessionId);
    if (!ses) {
      setNewExamForm((f) => ({ ...f, sessionId: '' }));
      return;
    }
    setNewExamForm((f) => ({
      ...f,
      sessionId: ses.id,
      sessionName: ses.name,
      sessionDate: ses.date,
      startTime: ses.startTime,
      endTime: ses.endTime,
      room: ses.room,
    }));
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const newId = await adminCreateExam(newExamForm);
      await onRefresh();
      setSelectedId(newId);
      setShowExamModal(false);
      setSuccessMsg(`Ujian "${newExamForm.subject}" (${newExamForm.sessionName || 'Baru'}) berhasil dibuat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat ujian.');
    } finally {
      setBusy(false);
    }
  };

  const openDuplicateSessionModal = () => {
    if (!currentExam) return;
    const nextSes =
      sessions.find((s) => s.id !== currentExam.sessionId) || sessions[0];
    setDupForm({
      title: currentExam.title,
      gradeLevel: currentExam.gradeLevel,
      sessionId: nextSes?.id ?? '',
      sessionName: nextSes?.name ?? 'Sesi 2 (Siang)',
      sessionDate: nextSes?.date ?? new Date().toISOString().slice(0, 10),
      startTime: nextSes?.startTime ?? '09:30',
      endTime: nextSes?.endTime ?? '11:00',
      room: nextSes?.room ?? 'Lab Komputer 1 & 2',
      durationMinutes: currentExam.durationMinutes,
    });
    setError(null);
    setShowDuplicateSessionModal(true);
  };

  const handleDuplicateToSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentExam) return;
    setBusy(true);
    setError(null);
    try {
      const newId = await adminDuplicateExamToSession(currentExam, dupForm);
      await onRefresh();
      setSelectedId(newId);
      setShowDuplicateSessionModal(false);
      setSuccessMsg(
        `Sesi baru "${dupForm.sessionName}" untuk ${currentExam.subject} berhasil dibuat beserta ${currentExam.questions.length} soalnya.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyalin ujian ke sesi baru.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateExamSetting = async (patch: Partial<ExamAdmin>) => {
    if (!currentExam) return;
    setBusy(true);
    setError(null);
    try {
      await adminUpdateExam(currentExam, patch);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui pengaturan ujian.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteExam = async (examId: string) => {
    setBusy(true);
    setError(null);
    try {
      await adminDeleteExam(examId);
      await onRefresh();
      setSelectedId('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus ujian.');
    } finally {
      setBusy(false);
    }
  };

  const openAddQuestion = (defaultType: QuestionType = 'PG') => {
    setEditingQ(null);
    setQForm({
      type: defaultType,
      prompt: '',
      options: ['', '', '', ''],
      correctIndex: 0,
      essayRubric: '',
      points: defaultType === 'ESAI' ? 20 : 10,
      imageUrl: '',
    });
    setShowImgUrlInput(false);
    setError(null);
    setShowQModal(true);
  };

  const openEditQuestion = (q: QuestionAdmin) => {
    setEditingQ(q);
    setQForm({
      type: q.type === 'ESAI' ? 'ESAI' : 'PG',
      prompt: q.prompt,
      options: q.options.length === 4 ? [...q.options] : ['', '', '', ''],
      correctIndex: q.correctIndex ?? 0,
      essayRubric: q.essayRubric ?? '',
      points: q.points ?? (q.type === 'ESAI' ? 20 : 10),
      imageUrl: q.imageUrl ?? '',
    });
    setShowImgUrlInput(Boolean(q.imageUrl && q.imageUrl.startsWith('https://')));
    setError(null);
    setShowQModal(true);
  };

  const handleQuestionImageFile = async (file: File) => {
    setCompressingImg(true);
    setError(null);
    try {
      const compressed = await compressImageFile(file);
      setQForm((f) => ({ ...f, imageUrl: compressed }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setCompressingImg(false);
    }
  };

  const handleQuestionModalPaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await handleQuestionImageFile(file);
          return;
        }
      }
    }
  };

  const handleDraftImageFile = async (idx: number, file: File) => {
    setError(null);
    try {
      const compressed = await compressImageFile(file);
      updateDraft(idx, { imageUrl: compressed });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses gambar soal.');
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentExam) return;
    if (qForm.imageUrl.trim() && !isValidQuestionImageUrl(qForm.imageUrl)) {
      setError('Format gambar tidak valid. Unggah gambar PNG/JPG/WebP/GIF atau gunakan tautan https://.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminSaveQuestion(currentExam, editingQ ? editingQ.id : null, qForm);
      await onRefresh();
      setShowQModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteQuestion = async (qId: string) => {
    if (!currentExam) return;
    setBusy(true);
    setError(null);
    try {
      await adminDeleteQuestion(currentExam, qId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus soal.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentExam) return;
    setError(null);
    setParsingFile(true);
    setImportFilename(file.name);
    setDrafts([]);
    try {
      const res = await api.parseQuestionFile(file);
      const optimizedDrafts = await Promise.all(
        res.questions.map(async (q) => {
          if (!q.imageUrl) return q;
          const optimized = await optimizeExtractedImageUrl(q.imageUrl);
          return optimized ? { ...q, imageUrl: optimized } : { ...q, imageUrl: undefined };
        })
      );
      setDrafts(optimizedDrafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca file soal.');
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleCommitImport = async () => {
    if (!currentExam || drafts.length === 0) return;
    setImportingDrafts(true);
    setError(null);
    try {
      const added = await adminImportQuestions(currentExam, drafts);
      await onRefresh();
      setShowImportModal(false);
      setDrafts([]);
      setImportFilename('');
      setSuccessMsg(
        `${added} soal dari file berhasil ditambahkan ke ${currentExam.subject}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan soal impor.');
    } finally {
      setImportingDrafts(false);
    }
  };

  const handleDownloadTemplate = async () => {
    setError(null);
    try {
      await api.downloadQuestionTemplate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh template Excel.');
    }
  };

  const updateDraft = (index: number, patch: Partial<ParsedQuestionDraft>) => {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  };

  return (
    <div className="space-y-5">
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Exam List */}
        <aside className="lg:col-span-4 min-w-0 bg-white border border-black/[0.06] rounded-[24px] p-4 sm:p-5 space-y-4 shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
          <div className="flex items-center justify-between pb-3.5 border-b border-[#E5EAF0]">
            <h2 className="text-sm font-extrabold text-[#0B3558] font-display">
              Daftar Ujian ({filteredExams.length})
            </h2>
            <button
              type="button"
              onClick={openNewExamModal}
              className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ujian Baru</span>
            </button>
          </div>

          <div className="space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#476788] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={examSearch}
                onChange={(e) => setExamSearch(e.target.value)}
                placeholder="Cari mapel atau sesi..."
                className="w-full pl-8 pr-3 py-1.5 text-xs text-[#0B3558] bg-[#F8FAFC] border border-[#E5EAF0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
              />
            </div>
            {sessions.length > 0 && (
              <select
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
                className="w-full px-3 py-1.5 text-xs text-[#0B3558] bg-[#F8FAFC] border border-[#E5EAF0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
              >
                <option value="ALL">Semua Sesi Ujian</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.startTime}–{s.endTime})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-0.5">
            {filteredExams.length === 0 ? (
              <p className="text-xs text-[#476788] py-6 text-center">
                Tidak ada ujian yang cocok dengan filter.
              </p>
            ) : (
              filteredExams.map((ex) => {
                const isSelected = currentExam?.id === ex.id;
                const pgCount = ex.questions.filter((q) => q.type !== 'ESAI').length;
                const essayCount = ex.questions.filter((q) => q.type === 'ESAI').length;

                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => setSelectedId(ex.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#EBF3FF] border-[#006BFF]'
                        : 'bg-white border-[#E5EAF0] hover:bg-[#F8FAFC] hover:border-[#BFDBFE]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#0B3558] truncate">
                        {ex.subject}
                      </span>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          ex.active ? 'text-emerald-700' : 'text-[#476788]'
                        }`}
                      >
                        {ex.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-xs text-[#476788] truncate mt-0.5">{ex.title}</p>
                    {ex.sessionName && (
                      <p className="text-[11px] font-semibold text-[#006BFF] truncate mt-1">
                        {ex.sessionName}
                        {ex.startTime && ex.endTime ? ` · ${ex.startTime}–${ex.endTime}` : ''}
                      </p>
                    )}
                    <p className="text-xs text-[#476788] mt-1 font-mono tabular-nums">
                      Kelas {ex.gradeLevel} · {pgCount} PG / {essayCount} Esai · Token {ex.token}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Detail & Questions */}
        <section className="lg:col-span-8 min-w-0 bg-white border border-black/[0.06] rounded-[24px] p-4 sm:p-6 space-y-6 shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
          {!currentExam ? (
            <div className="text-center py-12 text-sm text-[#476788]">
              Pilih atau buat ujian baru.
            </div>
          ) : (
            <>
              <div className="pb-5 border-b border-[#E5EAF0] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#006BFF]">
                    {currentExam.subject} · Kelas {currentExam.gradeLevel}
                    {currentExam.sessionName ? ` · ${currentExam.sessionName}` : ''}
                  </p>
                  <h2 className="text-xl font-extrabold text-[#0B3558] font-display mt-0.5">
                    {currentExam.title}
                  </h2>
                  {(currentExam.sessionDate || currentExam.startTime || currentExam.room) && (
                    <p className="text-xs text-[#476788] mt-1 tabular-nums">
                      {currentExam.sessionDate ? `${currentExam.sessionDate} · ` : ''}
                      {currentExam.startTime && currentExam.endTime
                        ? `${currentExam.startTime}–${currentExam.endTime} · `
                        : ''}
                      {currentExam.room || ''}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={openDuplicateSessionModal}
                    className="px-3 py-2 text-xs font-bold text-[#006BFF] bg-[#EBF3FF] border border-[#BFDBFE] hover:bg-[#DCEBFF] rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                    title="Buat sesi ujian baru untuk mata pelajaran ini beserta soalnya"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    <span>Tambah Sesi Baru</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleUpdateExamSetting({ active: !currentExam.active })
                    }
                    className={`px-3.5 py-2 text-xs font-semibold rounded-xl border cursor-pointer whitespace-nowrap transition-colors ${
                      currentExam.active
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-[#F1F5F9] border-[#D0D7DE] text-[#0B3558] hover:bg-[#E2E8F0]'
                    }`}
                  >
                    {currentExam.active ? 'Status: Aktif' : 'Status: Nonaktif'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteExam(currentExam.id)}
                    className="p-2 text-[#476788] hover:text-red-700 hover:bg-red-50 rounded-xl border border-[#D0D7DE] cursor-pointer transition-colors"
                    title="Hapus ujian"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Quick Settings Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 p-4 bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl text-sm">
                <div>
                  <label className="block text-xs font-medium text-[#476788] mb-1">
                    Sesi Ujian
                  </label>
                  <select
                    value={currentExam.sessionId ?? ''}
                    onChange={(e) => {
                      const ses = sessions.find((s) => s.id === e.target.value);
                      if (ses) {
                        handleUpdateExamSetting({
                          sessionId: ses.id,
                          sessionName: ses.name,
                          sessionDate: ses.date,
                          startTime: ses.startTime,
                          endTime: ses.endTime,
                          room: ses.room,
                        });
                      } else {
                        handleUpdateExamSetting({
                          sessionId: '',
                          sessionName: '',
                        });
                      }
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  >
                    <option value="">Belum dipilih</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#476788] mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={currentExam.durationMinutes}
                    onChange={(e) =>
                      handleUpdateExamSetting({
                        durationMinutes: Number(e.target.value) || 45,
                      })
                    }
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#476788] mb-1">
                    Batas Pelanggaran Tab
                  </label>
                  <select
                    value={currentExam.maxViolations}
                    onChange={(e) =>
                      handleUpdateExamSetting({
                        maxViolations: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 text-sm font-mono text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  >
                    <option value={1}>1× (Ketat)</option>
                    <option value={2}>2×</option>
                    <option value={3}>3× (Standar)</option>
                    <option value={5}>5×</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#476788] mb-1">
                    Token Masuk
                  </label>
                  <div className="px-3 py-1.5 text-sm font-mono font-bold bg-white border border-[#E5EAF0] rounded-xl text-[#006BFF]">
                    {currentExam.token}
                  </div>
                </div>
                <div className="flex flex-col justify-end">
                  <label className="flex items-center gap-2 text-xs font-medium text-[#0B3558] cursor-pointer py-1.5">
                    <input
                      type="checkbox"
                      checked={currentExam.showScoreToStudent}
                      onChange={(e) =>
                        handleUpdateExamSetting({
                          showScoreToStudent: e.target.checked,
                        })
                      }
                      className="rounded border-[#D0D7DE] accent-[#006BFF]"
                    />
                    <span>Tampilkan nilai ke siswa</span>
                  </label>
                </div>
              </div>

              {/* Questions List & Toolbar */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-extrabold text-[#0B3558] font-display">
                    Bank Soal ({currentExam.questions.length} Soal)
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setDrafts([]);
                        setImportFilename('');
                        setShowImportModal(true);
                      }}
                      className="px-3.5 py-2 text-xs font-bold text-[#006BFF] bg-[#EBF3FF] border border-[#BFDBFE] hover:bg-[#DCEBFF] rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Impor DOCX / PDF / Excel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddQuestion('ESAI')}
                      className="px-3.5 py-2 text-xs font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] hover:bg-[#F8FAFC] rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Soal Esai</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddQuestion('PG')}
                      className="px-3.5 py-2 text-xs font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Soal PG</span>
                    </button>
                  </div>
                </div>

                {currentExam.questions.length === 0 ? (
                  <p className="text-sm text-[#476788] py-8 text-center border border-dashed border-[#BFDBFE] bg-[#F8FAFC] rounded-2xl">
                    Belum ada soal. Tambah manual atau impor DOCX / PDF / Excel.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5EAF0] border border-[#E5EAF0] rounded-2xl overflow-hidden">
                    {currentExam.questions.map((q, idx) => {
                      const isEssay = q.type === 'ESAI';
                      return (
                        <div key={q.id} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-3 sm:gap-4">
                            <div className="space-y-1 flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#476788]">
                                <span className="font-mono font-bold text-[#0B3558]">
                                  Soal {idx + 1}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`font-semibold ${
                                    isEssay ? 'text-amber-700' : 'text-[#006BFF]'
                                  }`}
                                >
                                  {isEssay ? 'Soal Esai / Uraian' : 'Pilihan Ganda'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {q.points || (isEssay ? 20 : 10)} poin
                                </span>
                              </div>
                              <p className="text-sm font-medium text-[#0B3558] leading-relaxed whitespace-pre-line break-words">
                                {q.prompt}
                              </p>
                              {q.imageUrl && (
                                <div className="pt-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewImageSrc(q.imageUrl!)}
                                    className="group relative inline-block rounded-xl border border-[#E5EAF0] bg-[#F8FAFC] p-1.5 hover:border-[#006BFF] transition-colors cursor-zoom-in"
                                    title="Klik untuk memperbesar gambar soal"
                                  >
                                    <img
                                      src={q.imageUrl}
                                      alt={`Gambar Soal ${idx + 1}`}
                                      className="max-h-40 w-auto rounded-lg object-contain"
                                    />
                                    <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full bg-[#0B1320]/75 text-white text-[10px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1">
                                      <ZoomIn className="w-3 h-3" />
                                      <span>Perbesar</span>
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditQuestion(q)}
                                className="p-1.5 text-[#476788] hover:text-[#006BFF] hover:bg-[#EBF3FF] rounded-lg cursor-pointer transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteQuestion(q.id)}
                                className="p-1.5 text-[#476788] hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {isEssay ? (
                            <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-[#0B3558]">
                              <span className="font-semibold text-amber-900">
                                Rubrik / Kunci Referensi:{' '}
                              </span>
                              {q.essayRubric ? q.essayRubric : 'Dinilai manual oleh guru'}
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                              {q.options.map((opt, optIdx) => (
                                <div
                                  key={optIdx}
                                  className={`px-3 py-1.5 rounded-lg ${
                                    q.correctIndex === optIdx
                                      ? 'bg-emerald-50 text-emerald-900 font-semibold border border-emerald-200'
                                      : 'text-[#476788]'
                                  }`}
                                >
                                  <span className="font-mono font-bold mr-1.5">
                                    {OPTION_LETTERS[optIdx]}.
                                  </span>
                                  {opt}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* New Exam Modal (with Kurikulum Merdeka Subject & Session Picker) */}
      {showExamModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B3558]/50 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-lg w-full bg-white border border-[#E5EAF0] rounded-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_20px_50px_rgba(11,53,88,0.18)]">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
              <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                Buat Jadwal Ujian Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowExamModal(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateExam} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Mata Pelajaran (Kurikulum Merdeka SMP)
                </label>
                <select
                  value={selectedKmCode}
                  onChange={(e) => handleSelectKmSubject(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                >
                  {KURIKULUM_MERDEKA_CATEGORIES.map((cat) => (
                    <optgroup key={cat.id} label={cat.label}>
                      {KURIKULUM_MERDEKA_SMP_SUBJECTS.filter(
                        (s) => s.category === cat.id
                      ).map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <option value="__CUSTOM__">+ Mata Pelajaran Lainnya (Ketik Manual)</option>
                </select>
              </div>

              {selectedKmCode === '__CUSTOM__' && (
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Nama Mata Pelajaran Kustom
                  </label>
                  <input
                    type="text"
                    required
                    value={newExamForm.subject}
                    onChange={(e) =>
                      setNewExamForm({ ...newExamForm, subject: e.target.value })
                    }
                    placeholder="Contoh: Bahasa Sunda / Tahfidz"
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Judul Ujian
                </label>
                <input
                  type="text"
                  required
                  value={newExamForm.title}
                  onChange={(e) =>
                    setNewExamForm({ ...newExamForm, title: e.target.value })
                  }
                  placeholder="Contoh: Asesmen Sumatif Akhir Semester"
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Sesi Ujian
                  </label>
                  <select
                    value={newExamForm.sessionId}
                    onChange={(e) => handleSelectSessionInNewExam(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  >
                    <option value="">Isi Manual Sesi</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.startTime}–{s.endTime})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tingkat Kelas
                  </label>
                  <select
                    value={newExamForm.gradeLevel}
                    onChange={(e) =>
                      setNewExamForm({
                        ...newExamForm,
                        gradeLevel: e.target.value as 'VII' | 'VIII' | 'IX' | 'SEMUA',
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  >
                    <option value="IX">Kelas IX</option>
                    <option value="VIII">Kelas VIII</option>
                    <option value="VII">Kelas VII</option>
                    <option value="SEMUA">Semua Kelas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Label Sesi
                  </label>
                  <input
                    type="text"
                    value={newExamForm.sessionName}
                    onChange={(e) =>
                      setNewExamForm({ ...newExamForm, sessionName: e.target.value })
                    }
                    placeholder="Sesi 1 (Pagi)"
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Ruang Ujian
                  </label>
                  <input
                    type="text"
                    value={newExamForm.room}
                    onChange={(e) =>
                      setNewExamForm({ ...newExamForm, room: e.target.value })
                    }
                    placeholder="Lab Komputer 1 & 2"
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    value={newExamForm.sessionDate}
                    onChange={(e) =>
                      setNewExamForm({ ...newExamForm, sessionDate: e.target.value })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Jam Mulai
                  </label>
                  <input
                    type="time"
                    value={newExamForm.startTime}
                    onChange={(e) =>
                      setNewExamForm({ ...newExamForm, startTime: e.target.value })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Jam Selesai
                  </label>
                  <input
                    type="time"
                    value={newExamForm.endTime}
                    onChange={(e) =>
                      setNewExamForm({ ...newExamForm, endTime: e.target.value })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={newExamForm.durationMinutes}
                    onChange={(e) =>
                      setNewExamForm({
                        ...newExamForm,
                        durationMinutes: Number(e.target.value) || 45,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Maks. Pelanggaran Tab
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={newExamForm.maxViolations}
                    onChange={(e) =>
                      setNewExamForm({
                        ...newExamForm,
                        maxViolations: Number(e.target.value) || 3,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setShowExamModal(false)}
                  className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl cursor-pointer transition-colors"
                >
                  {busy ? 'Membuat...' : 'Buat Ujian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Duplicate Exam to New Session Modal */}
      {showDuplicateSessionModal && currentExam && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B1320]/50 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-md w-full bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_20px_50px_rgba(11,19,32,0.18)]">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E5EAF0]">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                  Duplikat ke Sesi Baru — {currentExam.subject}
                </h3>
                <p className="text-xs text-[#476788] mt-0.5">
                  Salin {currentExam.questions.length} soal dengan token baru.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDuplicateSessionModal(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleDuplicateToSession} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Pilih Sesi Tujuan
                </label>
                <select
                  value={dupForm.sessionId}
                  onChange={(e) => {
                    const ses = sessions.find((s) => s.id === e.target.value);
                    if (ses) {
                      setDupForm((f) => ({
                        ...f,
                        sessionId: ses.id,
                        sessionName: ses.name,
                        sessionDate: ses.date,
                        startTime: ses.startTime,
                        endTime: ses.endTime,
                        room: ses.room,
                      }));
                    } else {
                      setDupForm((f) => ({ ...f, sessionId: '' }));
                    }
                  }}
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                >
                  <option value="">Isi Manual Sesi</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.startTime}–{s.endTime})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Nama Sesi
                  </label>
                  <input
                    type="text"
                    required
                    value={dupForm.sessionName}
                    onChange={(e) =>
                      setDupForm({ ...dupForm, sessionName: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tingkat Kelas
                  </label>
                  <select
                    value={dupForm.gradeLevel}
                    onChange={(e) =>
                      setDupForm({
                        ...dupForm,
                        gradeLevel: e.target.value as 'VII' | 'VIII' | 'IX' | 'SEMUA',
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  >
                    <option value="IX">Kelas IX</option>
                    <option value="VIII">Kelas VIII</option>
                    <option value="VII">Kelas VII</option>
                    <option value="SEMUA">Semua Kelas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    value={dupForm.sessionDate}
                    onChange={(e) =>
                      setDupForm({ ...dupForm, sessionDate: e.target.value })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Mulai
                  </label>
                  <input
                    type="time"
                    value={dupForm.startTime}
                    onChange={(e) =>
                      setDupForm({ ...dupForm, startTime: e.target.value })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Selesai
                  </label>
                  <input
                    type="time"
                    value={dupForm.endTime}
                    onChange={(e) =>
                      setDupForm({ ...dupForm, endTime: e.target.value })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Ruang Ujian
                </label>
                <input
                  type="text"
                  value={dupForm.room}
                  onChange={(e) =>
                    setDupForm({ ...dupForm, room: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setShowDuplicateSessionModal(false)}
                  className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl cursor-pointer"
                >
                  {busy ? 'Menyalin...' : 'Buat Sesi Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Question Modal (PG & ESAI) */}
      {showQModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B3558]/50 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-lg w-full bg-white border border-[#E5EAF0] rounded-3xl p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_20px_50px_rgba(11,53,88,0.18)]">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
              <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                {editingQ ? 'Edit Soal Ujian' : 'Tambah Soal Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowQModal(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveQuestion}
              onPaste={handleQuestionModalPaste}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Jenis Soal
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setQForm((f) => ({
                          ...f,
                          type: 'PG',
                          points: f.points === 20 ? 10 : f.points,
                        }))
                      }
                      className={`py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                        qForm.type === 'PG'
                          ? 'bg-white text-[#0B3558] shadow-xs'
                          : 'text-[#476788]'
                      }`}
                    >
                      Pilihan Ganda
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setQForm((f) => ({
                          ...f,
                          type: 'ESAI',
                          points: f.points === 10 ? 20 : f.points,
                        }))
                      }
                      className={`py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                        qForm.type === 'ESAI'
                          ? 'bg-white text-[#0B3558] shadow-xs'
                          : 'text-[#476788]'
                      }`}
                    >
                      Soal Esai / Uraian
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Bobot Poin
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={qForm.points}
                    onChange={(e) =>
                      setQForm({ ...qForm, points: Number(e.target.value) || 10 })
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono tabular-nums text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Teks Pertanyaan
                </label>
                <textarea
                  rows={4}
                  required
                  value={qForm.prompt}
                  onChange={(e) => setQForm({ ...qForm, prompt: e.target.value })}
                  placeholder={
                    qForm.type === 'ESAI'
                      ? 'Tuliskan soal uraian atau instruksi esai...'
                      : 'Tuliskan pertanyaan pilihan ganda...'
                  }
                  className="w-full p-3 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                />
              </div>

              {/* Gambar Soal (Opsional) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-[#0B3558]">
                    Gambar Soal (Opsional)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowImgUrlInput((v) => !v)}
                    className="text-[11px] font-semibold text-[#006BFF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>{showImgUrlInput ? 'Sembunyikan input URL' : 'Atau tempel tautan URL'}</span>
                  </button>
                </div>

                {showImgUrlInput && (
                  <input
                    type="url"
                    value={qForm.imageUrl.startsWith('data:') ? '' : qForm.imageUrl}
                    onChange={(e) => setQForm((f) => ({ ...f, imageUrl: e.target.value }))}
                    placeholder="https://contoh.com/gambar-soal.png"
                    className="w-full px-3 py-2 text-xs text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                )}

                {qForm.imageUrl ? (
                  <div className="relative rounded-2xl border border-[#E5EAF0] bg-[#F8FAFC] p-3 flex flex-col items-center gap-2.5">
                    <img
                      src={qForm.imageUrl}
                      alt="Pratinjau gambar soal"
                      className="max-h-48 w-auto rounded-xl object-contain"
                    />
                    <div className="flex items-center gap-2">
                      <label className="px-3 py-1.5 text-xs font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] hover:bg-[#F1F5F9] rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                        <ImagePlus className="w-3.5 h-3.5 text-[#006BFF]" />
                        <span>Ganti Gambar</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleQuestionImageFile(f);
                            e.target.value = '';
                          }}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setQForm((f) => ({ ...f, imageUrl: '' }))}
                        className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="border border-dashed border-[#BFDBFE] bg-[#F8FAFC] hover:bg-[#EBF3FF]/60 rounded-2xl p-3.5 flex items-center justify-center gap-2.5 text-center cursor-pointer transition-colors">
                    <ImagePlus className="w-4 h-4 text-[#006BFF] shrink-0" />
                    <span className="text-xs font-medium text-[#476788]">
                      {compressingImg
                        ? 'Mengoptimalkan ukuran gambar...'
                        : 'Klik untuk unggah gambar (PNG/JPG/WebP) atau Ctrl+V di sini'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      disabled={compressingImg}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleQuestionImageFile(f);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>

              {qForm.type === 'PG' ? (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#0B3558]">
                    Pilihan Jawaban & Kunci Benar
                  </label>
                  {OPTION_LETTERS.map((letter, idx) => (
                    <div key={letter} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="correctIndex"
                        checked={qForm.correctIndex === idx}
                        onChange={() => setQForm({ ...qForm, correctIndex: idx })}
                        aria-label={`Kunci jawaban ${letter}`}
                        className="accent-[#006BFF]"
                      />
                      <span className="font-mono text-xs font-bold w-5 text-[#0B3558]">
                        {letter}.
                      </span>
                      <input
                        type="text"
                        required
                        value={qForm.options[idx]}
                        onChange={(e) => {
                          const next = [...qForm.options];
                          next[idx] = e.target.value;
                          setQForm({ ...qForm, options: next });
                        }}
                        placeholder={`Opsi ${letter}`}
                        className="min-w-0 flex-1 px-3 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Rubrik / Kunci Jawaban Referensi Guru (Opsional)
                  </label>
                  <textarea
                    rows={3}
                    value={qForm.essayRubric}
                    onChange={(e) =>
                      setQForm({ ...qForm, essayRubric: e.target.value })
                    }
                    placeholder="Panduan jawaban benar untuk memudahkan koreksi guru..."
                    className="w-full p-3 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setShowQModal(false)}
                  className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy || compressingImg}
                  className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-[#CBD5E1] rounded-xl cursor-pointer transition-colors"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import DOCX / PDF / Excel Modal */}
      {showImportModal && currentExam && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B3558]/50 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-3xl w-full bg-white border border-[#E5EAF0] rounded-3xl p-4 sm:p-6 space-y-5 max-h-[92vh] flex flex-col shadow-[0_20px_50px_rgba(11,53,88,0.18)]">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E5EAF0] shrink-0">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                  Impor Soal ({currentExam.subject})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-5 pr-1 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="border border-dashed border-[#BFDBFE] bg-[#EBF3FF]/60 hover:bg-[#EBF3FF] rounded-2xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
                  <Upload className="w-6 h-6 text-[#006BFF] mb-2" />
                  <span className="text-sm font-bold text-[#0B3558]">
                    {parsingFile
                      ? 'Membaca teks & gambar soal...'
                      : 'Pilih File (.docx / .doc / .pdf / .xlsx / .csv)'}
                  </span>
                  <span className="text-xs text-[#476788] mt-1">
                    {importFilename ? importFilename : 'Gambar di file .docx terbaca otomatis · Maks. 20 MB'}
                  </span>
                  <input
                    type="file"
                    accept=".docx,.doc,.pdf,.xlsx,.csv"
                    onChange={handleFileChange}
                    disabled={parsingFile}
                    className="sr-only"
                  />
                </label>

                <div className="border border-[#E5EAF0] bg-[#F8FAFC] rounded-2xl p-4 flex flex-col justify-between space-y-3 text-xs text-[#476788]">
                  <div className="space-y-1">
                    <p className="font-bold text-[#0B3558] flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#006BFF]" />
                      <span>Format</span>
                    </p>
                    <p>
                      <code className="font-mono text-[#0B3558]">1.</code> Pertanyaan (+ gambar di Word <code className="font-mono text-[#0B3558]">.docx</code>),{' '}
                      <code className="font-mono text-[#0B3558]">A–D</code>,{' '}
                      <code className="font-mono text-[#0B3558]">Kunci: B</code>. Tanpa opsi atau{' '}
                      <code className="font-mono text-[#0B3558]">[ESAI]</code> = esai.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="w-full px-3 py-2 text-xs font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] hover:bg-[#F8FAFC] rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Template Excel (.xlsx)</span>
                    <Download className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}

              {drafts.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-extrabold text-[#0B3558] font-display">
                      Pratinjau Soal Terdeteksi ({drafts.length} soal
                      {drafts.filter((d) => Boolean(d.imageUrl)).length > 0
                        ? ` · ${drafts.filter((d) => Boolean(d.imageUrl)).length} gambar`
                        : ''}
                      )
                    </h4>
                    <span className="text-xs text-[#476788]">
                      Periksa kembali sebelum disimpan
                    </span>
                  </div>

                  <div className="space-y-3">
                    {drafts.map((d, idx) => (
                      <div
                        key={idx}
                        className="p-4 border border-[#E5EAF0] rounded-2xl bg-white space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#0B3558]">
                              #{idx + 1}
                            </span>
                            <select
                              value={d.type}
                              onChange={(e) =>
                                updateDraft(idx, {
                                  type: e.target.value as QuestionType,
                                  points: e.target.value === 'ESAI' ? 20 : 10,
                                })
                              }
                              className="px-2 py-1 text-xs font-semibold text-[#0B3558] border border-[#D0D7DE] rounded-lg bg-[#F8FAFC]"
                            >
                              <option value="PG">Pilihan Ganda</option>
                              <option value="ESAI">Soal Esai</option>
                            </select>
                            <div className="flex items-center gap-1 text-xs text-[#476788]">
                              <span>Bobot:</span>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={d.points}
                                onChange={(e) =>
                                  updateDraft(idx, {
                                    points: Number(e.target.value) || 10,
                                  })
                                }
                                className="w-14 px-1.5 py-0.5 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-md"
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDrafts((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-xs text-red-600 hover:text-red-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          value={d.prompt}
                          onChange={(e) => updateDraft(idx, { prompt: e.target.value })}
                          className="w-full p-2.5 text-xs sm:text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                        />

                        {d.imageUrl ? (
                          <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-xl border border-[#E5EAF0] bg-[#F8FAFC]">
                            <img
                              src={d.imageUrl}
                              alt={`Gambar soal #${idx + 1}`}
                              className="h-20 w-auto max-w-[180px] rounded-lg object-contain bg-white border border-[#E5EAF0]"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="px-2.5 py-1 text-xs font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] hover:bg-[#F1F5F9] rounded-lg inline-flex items-center gap-1 cursor-pointer">
                                <ImagePlus className="w-3 h-3 text-[#006BFF]" />
                                <span>Ganti</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleDraftImageFile(idx, f);
                                    e.target.value = '';
                                  }}
                                  className="sr-only"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => updateDraft(idx, { imageUrl: undefined })}
                                className="px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Hapus Gambar</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#006BFF] bg-[#EBF3FF]/70 hover:bg-[#EBF3FF] border border-[#BFDBFE] rounded-lg cursor-pointer transition-colors">
                              <ImagePlus className="w-3.5 h-3.5" />
                              <span>+ Tambah Gambar</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleDraftImageFile(idx, f);
                                  e.target.value = '';
                                }}
                                className="sr-only"
                              />
                            </label>
                          </div>
                        )}

                        {d.type === 'PG' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {OPTION_LETTERS.map((letter, optIdx) => (
                              <div key={letter} className="flex items-center gap-1.5">
                                <input
                                  type="radio"
                                  name={`draft-key-${idx}`}
                                  checked={d.correctIndex === optIdx}
                                  onChange={() =>
                                    updateDraft(idx, { correctIndex: optIdx })
                                  }
                                  className="accent-[#006BFF]"
                                />
                                <span className="font-mono text-xs font-bold text-[#476788]">
                                  {letter}.
                                </span>
                                <input
                                  type="text"
                                  value={d.options[optIdx] || ''}
                                  onChange={(e) => {
                                    const nextOpts = [...d.options];
                                    nextOpts[optIdx] = e.target.value;
                                    updateDraft(idx, { options: nextOpts });
                                  }}
                                  className="min-w-0 flex-1 px-2.5 py-1 text-xs text-[#0B3558] border border-[#D0D7DE] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div>
                            <input
                              type="text"
                              value={d.essayRubric}
                              onChange={(e) =>
                                updateDraft(idx, { essayRubric: e.target.value })
                              }
                              placeholder="Rubrik / kunci jawaban referensi (opsional)"
                              className="w-full px-2.5 py-1.5 text-xs text-[#0B3558] border border-[#D0D7DE] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-3 border-t border-[#E5EAF0] shrink-0">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="w-full sm:w-auto px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer transition-colors"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={drafts.length === 0 || importingDrafts}
                onClick={handleCommitImport}
                className="w-full sm:w-auto px-5 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-[#CBD5E1] rounded-xl cursor-pointer transition-colors"
              >
                {importingDrafts
                  ? 'Menyimpan...'
                  : `Simpan ${drafts.length} Soal ke Bank Soal`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Image Preview Modal (Proctor Bank Soal) */}
      {previewImageSrc && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewImageSrc(null)}
          className="fixed inset-0 z-50 bg-[#0B1320]/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl w-full bg-white rounded-3xl p-3 sm:p-4 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setPreviewImageSrc(null)}
              aria-label="Tutup pratinjau gambar"
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-[#0B1320]/80 text-white hover:bg-[#0B1320] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewImageSrc}
              alt="Pratinjau gambar soal"
              className="max-h-[80vh] w-auto mx-auto rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
