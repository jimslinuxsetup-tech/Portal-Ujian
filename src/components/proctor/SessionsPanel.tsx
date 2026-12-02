import React, { useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  KURIKULUM_MERDEKA_CATEGORIES,
  KURIKULUM_MERDEKA_SMP_SUBJECTS,
  SESSION_PRESETS,
} from '../../constants/kurikulumMerdeka';
import {
  adminCreateExam,
  adminCreateKurikulumMerdekaBatch,
  adminCreateSession,
  adminDeleteSession,
  adminUpdateSession,
} from '../../services/examFirestore';
import type { ExamAdmin, ExamSession } from '../../types';

interface SessionsPanelProps {
  sessions: ExamSession[];
  exams: ExamAdmin[];
  onRefresh: () => Promise<void>;
  onOpenExamInBank?: (examId: string) => void;
}

const TODAY_ISO = new Date().toISOString().slice(0, 10);

export const SessionsPanel: React.FC<SessionsPanelProps> = ({
  sessions,
  exams,
  onRefresh,
  onOpenExamInBank,
}) => {
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [editingSession, setEditingSession] = useState<ExamSession | null>(null);
  const [sessionForm, setSessionForm] = useState({
    name: '',
    date: TODAY_ISO,
    startTime: '07:30',
    endTime: '09:00',
    room: 'Lab Komputer 1 & 2',
    notes: '',
    active: true,
  });

  // Quick add exam into a specific session
  const [addExamSession, setAddExamSession] = useState<ExamSession | null>(null);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>('MTK');
  const [customSubject, setCustomSubject] = useState<string>('');
  const [examTitle, setExamTitle] = useState<string>('Asesmen Sumatif Matematika');
  const [examGrade, setExamGrade] = useState<'VII' | 'VIII' | 'IX' | 'SEMUA'>('IX');
  const [examDuration, setExamDuration] = useState<number>(90);
  const [examMaxViolations, setExamMaxViolations] = useState<number>(3);

  // Batch generate Kurikulum Merdeka subjects into a session
  const [showKmBatchModal, setShowKmBatchModal] = useState(false);
  const [batchSessionId, setBatchSessionId] = useState<string>(sessions[0]?.id ?? '');
  const [batchGrade, setBatchGrade] = useState<'VII' | 'VIII' | 'IX' | 'SEMUA'>('SEMUA');
  const [batchPrefix, setBatchPrefix] = useState<string>('Asesmen Akhir');
  const [selectedCodes, setSelectedCodes] = useState<string[]>(() =>
    KURIKULUM_MERDEKA_SMP_SUBJECTS.filter((s) => s.category === 'WAJIB').map((s) => s.code)
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const openCreateSession = () => {
    setEditingSession(null);
    const nextNum = sessions.length + 1;
    setSessionForm({
      name: `Sesi ${nextNum}`,
      date: TODAY_ISO,
      startTime: '07:30',
      endTime: '09:00',
      room: 'Lab Komputer 1 & 2',
      notes: '',
      active: true,
    });
    setError(null);
    setShowSessionModal(true);
  };

  const openEditSession = (ses: ExamSession) => {
    setEditingSession(ses);
    setSessionForm({
      name: ses.name,
      date: ses.date,
      startTime: ses.startTime,
      endTime: ses.endTime,
      room: ses.room,
      notes: ses.notes ?? '',
      active: ses.active,
    });
    setError(null);
    setShowSessionModal(true);
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editingSession) {
        await adminUpdateSession(editingSession, sessionForm);
        setSuccessMsg(`Sesi "${sessionForm.name}" berhasil diperbarui.`);
      } else {
        await adminCreateSession(sessionForm);
        setSuccessMsg(`Sesi ujian "${sessionForm.name}" berhasil ditambahkan.`);
      }
      await onRefresh();
      setShowSessionModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan sesi ujian.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSessionActive = async (ses: ExamSession) => {
    setBusy(true);
    setError(null);
    try {
      await adminUpdateSession(ses, { active: !ses.active });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status sesi.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSession = async (ses: ExamSession) => {
    setBusy(true);
    setError(null);
    try {
      await adminDeleteSession(ses.id);
      setSuccessMsg(`Sesi "${ses.name}" dihapus.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus sesi.');
    } finally {
      setBusy(false);
    }
  };

  const openAddExamForSession = (ses: ExamSession) => {
    const defaultSubj = KURIKULUM_MERDEKA_SMP_SUBJECTS.find((s) => s.code === 'MTK')!;
    setAddExamSession(ses);
    setSelectedSubjectCode(defaultSubj.code);
    setCustomSubject('');
    setExamTitle(`Ujian Sekolah ${defaultSubj.shortName}`);
    setExamGrade('IX');
    setExamDuration(defaultSubj.defaultDuration);
    setExamMaxViolations(3);
    setError(null);
  };

  const handleSubjectPick = (code: string) => {
    setSelectedSubjectCode(code);
    if (code === '__CUSTOM__') {
      setExamTitle('');
      return;
    }
    const subj = KURIKULUM_MERDEKA_SMP_SUBJECTS.find((s) => s.code === code);
    if (subj) {
      setExamTitle(`Ujian Sekolah ${subj.shortName}`);
      setExamDuration(subj.defaultDuration);
    }
  };

  const handleCreateExamInSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addExamSession) return;
    const isCustom = selectedSubjectCode === '__CUSTOM__';
    const subjObj = KURIKULUM_MERDEKA_SMP_SUBJECTS.find(
      (s) => s.code === selectedSubjectCode
    );
    const subjectName = isCustom ? customSubject.trim() : subjObj?.name || '';
    if (!subjectName) {
      setError('Mohon isi nama mata pelajaran.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const newExamId = await adminCreateExam({
        title: examTitle.trim() || `Ujian ${subjectName}`,
        subject: subjectName,
        subjectCode: isCustom ? undefined : subjObj?.code,
        gradeLevel: examGrade,
        sessionId: addExamSession.id,
        sessionName: addExamSession.name,
        sessionDate: addExamSession.date,
        startTime: addExamSession.startTime,
        endTime: addExamSession.endTime,
        room: addExamSession.room,
        durationMinutes: examDuration,
        maxViolations: examMaxViolations,
        showScoreToStudent: true,
      });
      await onRefresh();
      setAddExamSession(null);
      setSuccessMsg(
        `Mata pelajaran ${subjectName} berhasil ditambahkan ke ${addExamSession.name}.`
      );
      if (onOpenExamInBank) {
        onOpenExamInBank(newExamId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambahkan ujian ke sesi.');
    } finally {
      setBusy(false);
    }
  };

  const toggleBatchCode = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCodes.length === 0) {
      setError('Pilih minimal satu mata pelajaran Kurikulum Merdeka.');
      return;
    }
    const targetSession = sessions.find((s) => s.id === batchSessionId) || sessions[0];
    setBusy(true);
    setError(null);
    try {
      const res = await adminCreateKurikulumMerdekaBatch({
        subjectCodes: selectedCodes,
        existingExams: exams,
        gradeLevel: batchGrade,
        titlePrefix: batchPrefix,
        sessionId: targetSession?.id,
        sessionName: targetSession?.name,
        sessionDate: targetSession?.date,
        startTime: targetSession?.startTime,
        endTime: targetSession?.endTime,
        room: targetSession?.room,
        maxViolations: 3,
        showScoreToStudent: true,
        skipExisting: true,
      });
      await onRefresh();
      setShowKmBatchModal(false);
      setSuccessMsg(
        `${res.created} jadwal mapel Kurikulum Merdeka berhasil dibuat${
          res.skipped > 0 ? ` (${res.skipped} dilewati karena sudah ada)` : ''
        }.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal membuat paket jadwal Kurikulum Merdeka.'
      );
    } finally {
      setBusy(false);
    }
  };

  const unassignedExams = exams.filter(
    (ex) =>
      !ex.sessionId &&
      !sessions.some(
        (s) => s.name.toLowerCase() === (ex.sessionName || '').toLowerCase()
      )
  );

  return (
    <div className="space-y-6">
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between gap-3">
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

      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-lg font-extrabold text-[#0B3558] font-display">
          Sesi Ujian
        </h2>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setBatchSessionId(sessions[0]?.id ?? '');
              setError(null);
              setShowKmBatchModal(true);
            }}
            className="px-3.5 py-2 text-xs font-bold text-[#006BFF] bg-[#EBF3FF] border border-[#BFDBFE] hover:bg-[#DCEBFF] rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Tambah Mapel Kurikulum Merdeka</span>
          </button>
          <button
            type="button"
            onClick={openCreateSession}
            className="px-3.5 py-2 text-xs font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Sesi</span>
          </button>
        </div>
      </div>

      {/* Sessions Grid */}
      {sessions.length === 0 ? (
        <div className="bg-white border border-dashed border-[#BFDBFE] rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm text-[#476788]">Belum ada sesi ujian.</p>
          <button
            type="button"
            onClick={openCreateSession}
            className="px-4 py-2 text-xs font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Sesi</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {sessions.map((ses) => {
            const sessionExams = exams.filter(
              (ex) =>
                ex.sessionId === ses.id ||
                (ex.sessionName &&
                  ex.sessionName.trim().toLowerCase() === ses.name.trim().toLowerCase())
            );

            return (
              <article
                key={ses.id}
                className="bg-white border border-[#E5EAF0] rounded-2xl p-5 space-y-4 shadow-[0_10px_30px_rgba(11,53,88,0.04)] flex flex-col justify-between"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-[#E5EAF0]">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-extrabold text-[#0B3558] font-display">
                          {ses.name}
                        </h3>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                            ses.active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-[#476788] border border-[#D0D7DE]'
                          }`}
                        >
                          {ses.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                      {ses.notes && (
                        <p className="text-xs text-[#476788] mt-0.5">{ses.notes}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleSessionActive(ses)}
                        className="px-2.5 py-1 text-xs font-semibold text-[#0B3558] bg-[#F8FAFC] hover:bg-[#EBF3FF] border border-[#D0D7DE] rounded-lg cursor-pointer transition-colors"
                      >
                        {ses.active ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditSession(ses)}
                        className="p-1.5 text-[#476788] hover:text-[#006BFF] hover:bg-[#EBF3FF] rounded-lg cursor-pointer transition-colors"
                        title="Edit sesi"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteSession(ses)}
                        className="p-1.5 text-[#476788] hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                        title="Hapus sesi"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl p-3">
                    <div className="flex items-center gap-1.5 text-[#0B1320] min-w-0">
                      <Calendar className="w-3.5 h-3.5 text-[#006BFF] shrink-0" />
                      <span className="font-mono tabular-nums truncate">{ses.date}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[#0B1320] min-w-0">
                      <Clock className="w-3.5 h-3.5 text-[#006BFF] shrink-0" />
                      <span className="font-mono tabular-nums truncate">
                        {ses.startTime}–{ses.endTime}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[#0B1320] min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-[#006BFF] shrink-0" />
                      <span className="truncate">{ses.room}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#0B3558]">
                        Ujian Terjadwal di Sesi Ini ({sessionExams.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => openAddExamForSession(ses)}
                        className="text-xs font-bold text-[#006BFF] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Mapel ke Sesi Ini</span>
                      </button>
                    </div>

                    {sessionExams.length === 0 ? (
                      <p className="text-xs text-[#476788] py-3 px-3 rounded-xl border border-dashed border-[#E5EAF0] bg-[#F8FAFC] text-center">
                        Belum ada mata pelajaran pada sesi ini.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#E5EAF0] border border-[#E5EAF0] rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                        {sessionExams.map((ex) => (
                          <div
                            key={ex.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white hover:bg-[#F8FAFC] text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-[#0B3558] truncate">
                                {ex.subject}
                              </p>
                              <p className="text-[#476788] truncate">
                                Kelas {ex.gradeLevel} · {ex.questionCount} soal ·{' '}
                                {ex.durationMinutes} mnt
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold text-[#006BFF] bg-[#EBF3FF] px-2 py-0.5 rounded-md">
                                {ex.token}
                              </span>
                              {onOpenExamInBank && (
                                <button
                                  type="button"
                                  onClick={() => onOpenExamInBank(ex.id)}
                                  className="p-1 text-[#476788] hover:text-[#006BFF] cursor-pointer"
                                  title="Kelola Bank Soal"
                                >
                                  <BookOpen className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {unassignedExams.length > 0 && (
        <div className="bg-white border border-[#E5EAF0] rounded-2xl p-5 space-y-3 shadow-[0_10px_30px_rgba(11,53,88,0.04)]">
          <h3 className="text-sm font-extrabold text-[#0B3558] font-display">
            Ujian Tanpa Kategori Sesi ({unassignedExams.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {unassignedExams.map((ex) => (
              <div
                key={ex.id}
                className="p-3 border border-[#E5EAF0] rounded-xl bg-[#F8FAFC] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#0B3558] truncate">{ex.subject}</p>
                  <p className="text-[#476788] truncate">
                    Kelas {ex.gradeLevel} · Token {ex.token}
                  </p>
                </div>
                {onOpenExamInBank && (
                  <button
                    type="button"
                    onClick={() => onOpenExamInBank(ex.id)}
                    className="px-2.5 py-1 text-xs font-semibold text-[#006BFF] bg-white border border-[#BFDBFE] rounded-lg cursor-pointer shrink-0"
                  >
                    Atur
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Session */}
      {showSessionModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B1320]/50 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-lg w-full bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_20px_50px_rgba(11,19,32,0.18)]">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
              <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                {editingSession ? 'Edit Sesi Ujian' : 'Tambah Sesi Ujian Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowSessionModal(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!editingSession && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#476788]">
                  Isi Cepat Template Sesi:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SESSION_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() =>
                        setSessionForm((f) => ({
                          ...f,
                          name: preset.name,
                          startTime: preset.startTime,
                          endTime: preset.endTime,
                          room: preset.room,
                          notes: preset.notes,
                        }))
                      }
                      className="px-2.5 py-1 text-xs font-semibold text-[#006BFF] bg-[#EBF3FF] hover:bg-[#DCEBFF] rounded-lg cursor-pointer transition-colors"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveSession} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Nama Sesi Ujian
                </label>
                <input
                  type="text"
                  required
                  value={sessionForm.name}
                  onChange={(e) =>
                    setSessionForm({ ...sessionForm, name: e.target.value })
                  }
                  placeholder="Contoh: Sesi 1 (Pagi) / Sesi Susulan"
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    required
                    value={sessionForm.date}
                    onChange={(e) =>
                      setSessionForm({ ...sessionForm, date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Jam Mulai
                  </label>
                  <input
                    type="time"
                    required
                    value={sessionForm.startTime}
                    onChange={(e) =>
                      setSessionForm({ ...sessionForm, startTime: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Jam Selesai
                  </label>
                  <input
                    type="time"
                    required
                    value={sessionForm.endTime}
                    onChange={(e) =>
                      setSessionForm({ ...sessionForm, endTime: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Ruang / Laboratorium
                </label>
                <input
                  type="text"
                  required
                  value={sessionForm.room}
                  onChange={(e) =>
                    setSessionForm({ ...sessionForm, room: e.target.value })
                  }
                  placeholder="Lab Komputer 1 & 2"
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Keterangan / Catatan Sesi (Opsional)
                </label>
                <input
                  type="text"
                  value={sessionForm.notes}
                  onChange={(e) =>
                    setSessionForm({ ...sessionForm, notes: e.target.value })
                  }
                  placeholder="Misal: Khusus kelas IX A dan IX B"
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[#0B3558] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sessionForm.active}
                  onChange={(e) =>
                    setSessionForm({ ...sessionForm, active: e.target.checked })
                  }
                  className="rounded border-[#D0D7DE] accent-[#006BFF]"
                />
                <span>Sesi aktif dan dapat dipilih siswa</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setShowSessionModal(false)}
                  className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl cursor-pointer"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Sesi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Quick Add Exam (Mapel Kurikulum Merdeka) to Selected Session */}
      {addExamSession && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B1320]/50 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-md w-full bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_20px_50px_rgba(11,19,32,0.18)]">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E5EAF0]">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                  Tambah Ujian ke {addExamSession.name}
                </h3>
                <p className="text-xs text-[#476788] mt-0.5">
                  {addExamSession.date} · {addExamSession.startTime}–{addExamSession.endTime} ·{' '}
                  {addExamSession.room}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddExamSession(null)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateExamInSession} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Mata Pelajaran (Kurikulum Merdeka)
                </label>
                <select
                  value={selectedSubjectCode}
                  onChange={(e) => handleSubjectPick(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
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
                  <option value="__CUSTOM__">+ Mata Pelajaran Lainnya (Kustom)</option>
                </select>
              </div>

              {selectedSubjectCode === '__CUSTOM__' && (
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Nama Mata Pelajaran Kustom
                  </label>
                  <input
                    type="text"
                    required
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value)}
                    placeholder="Contoh: Bahasa Arab / Tahfidz"
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Judul Jadwal Ujian
                </label>
                <input
                  type="text"
                  required
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="Contoh: Ujian Sekolah Matematika"
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tingkat
                  </label>
                  <select
                    value={examGrade}
                    onChange={(e) =>
                      setExamGrade(
                        e.target.value as 'VII' | 'VIII' | 'IX' | 'SEMUA'
                      )
                    }
                    className="w-full px-3 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  >
                    <option value="IX">Kelas IX</option>
                    <option value="VIII">Kelas VIII</option>
                    <option value="VII">Kelas VII</option>
                    <option value="SEMUA">Semua</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Durasi (Mnt)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={examDuration}
                    onChange={(e) =>
                      setExamDuration(Number(e.target.value) || 60)
                    }
                    className="w-full px-3 py-2 text-sm font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Maks. Tab
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={examMaxViolations}
                    onChange={(e) =>
                      setExamMaxViolations(Number(e.target.value) || 3)
                    }
                    className="w-full px-3 py-2 text-sm font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setAddExamSession(null)}
                  className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl cursor-pointer"
                >
                  {busy ? 'Menambahkan...' : 'Buat & Buka Bank Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Batch Generate Kurikulum Merdeka Subjects */}
      {showKmBatchModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B3558]/50 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-2xl w-full bg-white border border-[#E5EAF0] rounded-3xl p-4 sm:p-6 space-y-4 max-h-[90vh] flex flex-col shadow-[0_20px_50px_rgba(11,53,88,0.18)]">
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#E5EAF0] shrink-0">
              <h3 className="text-base font-extrabold text-[#0B3558] font-display">
                Pilih Mapel Kurikulum Merdeka (SMP)
              </h3>
              <button
                type="button"
                onClick={() => setShowKmBatchModal(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleBatchSubmit}
              className="overflow-y-auto space-y-4 pr-1 flex-1"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-[#F8FAFC] border border-[#E5EAF0] rounded-2xl">
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Awalan Judul Ujian
                  </label>
                  <input
                    type="text"
                    required
                    value={batchPrefix}
                    onChange={(e) => setBatchPrefix(e.target.value)}
                    placeholder="Asesmen Sumatif"
                    className="w-full px-3 py-2 text-xs text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tingkat Kelas
                  </label>
                  <select
                    value={batchGrade}
                    onChange={(e) =>
                      setBatchGrade(
                        e.target.value as 'VII' | 'VIII' | 'IX' | 'SEMUA'
                      )
                    }
                    className="w-full px-3 py-2 text-xs text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  >
                    <option value="SEMUA">Semua Kelas (VII–IX)</option>
                    <option value="VII">Kelas VII</option>
                    <option value="VIII">Kelas VIII</option>
                    <option value="IX">Kelas IX</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                    Tetapkan ke Sesi Ujian
                  </label>
                  <select
                    value={batchSessionId}
                    onChange={(e) => setBatchSessionId(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  >
                    {sessions.length === 0 && <option value="">Tanpa Sesi</option>}
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.startTime}–{s.endTime})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#0B3558]">
                  Terpilih: {selectedCodes.length} dari{' '}
                  {KURIKULUM_MERDEKA_SMP_SUBJECTS.length} mata pelajaran
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCodes(
                        KURIKULUM_MERDEKA_SMP_SUBJECTS.map((s) => s.code)
                      )
                    }
                    className="px-2.5 py-1 font-semibold text-[#006BFF] bg-[#EBF3FF] rounded-lg cursor-pointer"
                  >
                    Pilih Semua Mapel
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCodes(
                        KURIKULUM_MERDEKA_SMP_SUBJECTS.filter(
                          (s) => s.category === 'WAJIB'
                        ).map((s) => s.code)
                      )
                    }
                    className="px-2.5 py-1 font-semibold text-[#0B3558] bg-[#F1F5F9] rounded-lg cursor-pointer"
                  >
                    Hanya Wajib Umum
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCodes([])}
                    className="px-2.5 py-1 font-semibold text-[#476788] bg-[#F1F5F9] rounded-lg cursor-pointer"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                {KURIKULUM_MERDEKA_CATEGORIES.map((cat) => {
                  const list = KURIKULUM_MERDEKA_SMP_SUBJECTS.filter(
                    (s) => s.category === cat.id
                  );
                  return (
                    <div
                      key={cat.id}
                      className="border border-[#E5EAF0] rounded-2xl p-3.5 space-y-2.5"
                    >
                      <p className="text-xs font-extrabold text-[#0B3558] font-display">
                        {cat.label}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {list.map((subj) => {
                          const checked = selectedCodes.includes(subj.code);
                          return (
                            <label
                              key={subj.code}
                              className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-[#EBF3FF]/70 border-[#006BFF] text-[#0B3558]'
                                  : 'bg-white border-[#E5EAF0] text-[#476788] hover:bg-[#F8FAFC]'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleBatchCode(subj.code)}
                                  className="rounded border-[#D0D7DE] accent-[#006BFF] shrink-0"
                                />
                                <span className="font-semibold truncate">
                                  {subj.name}
                                </span>
                              </span>
                              <span className="font-mono text-[11px] shrink-0 opacity-80">
                                {subj.defaultDuration}m
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-3 border-t border-[#E5EAF0] shrink-0">
                <button
                  type="button"
                  onClick={() => setShowKmBatchModal(false)}
                  className="w-full sm:w-auto px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy || selectedCodes.length === 0}
                  className="w-full sm:w-auto px-5 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-slate-300 rounded-xl cursor-pointer"
                >
                  {busy
                    ? 'Membuat Jadwal...'
                    : `Buat ${selectedCodes.length} Jadwal Ujian`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
