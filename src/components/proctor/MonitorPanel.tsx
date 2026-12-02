import React, { useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import {
  Check,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  LockOpen,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  adminAttemptAction,
  adminGradeAttemptEssays,
  adminUpdateExam,
} from '../../services/examFirestore';
import type { ExamAdmin, MonitorAttemptRow } from '../../types';
import { SmoothBanner, SmoothModal } from '../MotionPrimitives';

interface MonitorPanelProps {
  exams: ExamAdmin[];
  attempts: MonitorAttemptRow[];
  onRefresh: () => Promise<void>;
}

const STATUS_LABELS: Record<string, { label: string; style: string }> = {
  BELUM_MULAI: { label: 'Siap Mulai', style: 'text-[#476788]' },
  SEDANG_UJIAN: { label: 'Sedang Ujian', style: 'text-[#006BFF] font-semibold' },
  TERKUNCI: { label: 'Terkunci Tab', style: 'text-red-700 font-semibold' },
  SELESAI: { label: 'Selesai', style: 'text-emerald-700 font-semibold' },
};

export const MonitorPanel: React.FC<MonitorPanelProps> = ({
  exams,
  attempts,
  onRefresh,
}) => {
  const [selectedExamId, setSelectedExamId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inspectRow, setInspectRow] = useState<MonitorAttemptRow | null>(null);

  const [gradingRow, setGradingRow] = useState<MonitorAttemptRow | null>(null);
  const [essayInputs, setEssayInputs] = useState<
    Record<string, { score: number; feedback: string }>
  >({});
  const [savingGrades, setSavingGrades] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const filteredAttempts = useMemo(() => {
    return attempts.filter((row) => {
      if (selectedExamId !== 'ALL' && row.attempt.examId !== selectedExamId) return false;
      if (statusFilter !== 'ALL' && row.attempt.status !== statusFilter) return false;
      return true;
    });
  }, [attempts, selectedExamId, statusFilter]);

  const counts = useMemo(() => {
    const scope =
      selectedExamId === 'ALL'
        ? attempts
        : attempts.filter((a) => a.attempt.examId === selectedExamId);
    return {
      total: scope.length,
      ongoing: scope.filter((a) => a.attempt.status === 'SEDANG_UJIAN').length,
      locked: scope.filter((a) => a.attempt.status === 'TERKUNCI').length,
      done: scope.filter((a) => a.attempt.status === 'SELESAI').length,
    };
  }, [attempts, selectedExamId]);

  const activeExam =
    selectedExamId !== 'ALL'
      ? exams.find((e) => e.id === selectedExamId) || null
      : exams.find((e) => e.active) || exams[0] || null;

  const handleCopyToken = async (exam: ExamAdmin) => {
    try {
      await navigator.clipboard.writeText(exam.token);
      setCopiedId(exam.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // fallback ignore
    }
  };

  const handleRotateToken = async (exam: ExamAdmin) => {
    setBusyId(exam.id);
    setError(null);
    try {
      await adminUpdateExam(exam, { rotateToken: true });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui token.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAttemptAction = async (
    row: MonitorAttemptRow,
    action: 'unlock' | 'reset' | 'force_submit'
  ) => {
    const exam = exams.find((e) => e.id === row.attempt.examId);
    if (!exam) return;
    setBusyId(row.attempt.id);
    setError(null);
    try {
      await adminAttemptAction(row.attempt, exam, action);
      await onRefresh();
      if (inspectRow?.attempt.id === row.attempt.id) {
        setInspectRow(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan aksi pengawas.');
    } finally {
      setBusyId(null);
    }
  };

  const openEssayGrading = (row: MonitorAttemptRow) => {
    const exam = exams.find((e) => e.id === row.attempt.examId);
    if (!exam) return;
    const init: Record<string, { score: number; feedback: string }> = {};
    for (const q of exam.questions) {
      if (q.type !== 'ESAI') continue;
      const existing = row.attempt.essayScores?.[q.id];
      init[q.id] = {
        score: existing ? existing.score : 0,
        feedback: existing?.feedback ?? '',
      };
    }
    setEssayInputs(init);
    setGradingRow(row);
    setError(null);
  };

  const handleSaveEssayGrades = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingRow) return;
    const exam = exams.find((ex) => ex.id === gradingRow.attempt.examId);
    if (!exam) return;
    setSavingGrades(true);
    setError(null);
    try {
      await adminGradeAttemptEssays(gradingRow.attempt, exam, essayInputs);
      await onRefresh();
      setGradingRow(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan nilai esai.');
    } finally {
      setSavingGrades(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'NISN',
      'Nama Siswa',
      'Kelas',
      'Ruang',
      'Mata Pelajaran',
      'Status',
      'Status Koreksi',
      'Pelanggaran Tab',
      'Terjawab',
      'Total Soal',
      'Nilai',
      'Waktu Selesai',
    ];
    const rows = filteredAttempts.map((r) => [
      r.student.nisn,
      `"${r.student.nama.replace(/"/g, '""')}"`,
      r.student.kelas,
      r.student.ruang,
      `"${r.examSubject.replace(/"/g, '""')}"`,
      r.attempt.status,
      r.attempt.gradingStatus,
      r.attempt.tabViolations,
      Object.keys(r.attempt.answers).length,
      r.attempt.totalQuestions,
      r.attempt.score ?? '',
      r.attempt.submittedAt ?? '',
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap-ujian-smp-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const gradingExam = gradingRow
    ? exams.find((e) => e.id === gradingRow.attempt.examId) || null
    : null;

  return (
    <div className="space-y-6">
      <SmoothBanner
        show={Boolean(error)}
        variant="error"
        onDismiss={() => setError(null)}
      >
        {error}
      </SmoothBanner>

      {activeExam && (
        <div className="bg-white border border-black/[0.06] rounded-[24px] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#64748B] mb-1 truncate">
              Token Ujian Aktif · {activeExam.subject}
              {activeExam.sessionName ? ` · ${activeExam.sessionName}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <span className="text-xl sm:text-2xl font-extrabold font-mono tracking-widest text-[#006BFF] tabular-nums">
                {activeExam.token}
              </span>
              <button
                type="button"
                onClick={() => handleCopyToken(activeExam)}
                className="px-3 py-1.5 text-xs font-semibold text-[#0B1320] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-full flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                {copiedId === activeExam.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleRotateToken(activeExam)}
                disabled={busyId === activeExam.id}
                className="px-3 py-1.5 text-xs font-semibold text-[#006BFF] bg-[#EBF3FF] hover:bg-[#DCEBFF] rounded-full flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Acak Token</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 min-w-0">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full sm:w-auto sm:max-w-xs min-w-0 px-3.5 py-2 text-sm text-[#0B1320] bg-white border border-[#D0D7DE] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
            >
              <option value="ALL">Semua Mata Pelajaran</option>
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.subject}
                  {ex.sessionName ? ` (${ex.sessionName})` : ''} — {ex.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="w-full sm:w-auto justify-center px-4 py-2 text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors shrink-0"
            >
              <Download className="w-4 h-4 text-[#006BFF]" />
              <span>Ekspor CSV</span>
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5EAF0] rounded-2xl p-5 shadow-[0_10px_30px_rgba(11,53,88,0.04)]">
          <p className="text-xs font-medium text-[#476788]">Total Peserta</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-[#0B3558] mt-1.5">
            {counts.total}
          </p>
        </div>
        <div className="bg-white border border-[#E5EAF0] rounded-2xl p-5 shadow-[0_10px_30px_rgba(11,53,88,0.04)]">
          <p className="text-xs font-medium text-[#476788]">Sedang Ujian</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-[#006BFF] mt-1.5">
            {counts.ongoing}
          </p>
        </div>
        <div className="bg-white border border-[#E5EAF0] rounded-2xl p-5 shadow-[0_10px_30px_rgba(11,53,88,0.04)]">
          <p className="text-xs font-medium text-[#476788]">Terkunci</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-red-600 mt-1.5">
            {counts.locked}
          </p>
        </div>
        <div className="bg-white border border-[#E5EAF0] rounded-2xl p-5 shadow-[0_10px_30px_rgba(11,53,88,0.04)]">
          <p className="text-xs font-medium text-[#476788]">Selesai</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-emerald-600 mt-1.5">
            {counts.done}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <LayoutGroup id="monitorStatusFilter">
          <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-2xl sm:rounded-full w-full sm:w-auto">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'SEDANG_UJIAN', label: 'Sedang Ujian' },
              { id: 'TERKUNCI', label: 'Terkunci' },
              { id: 'SELESAI', label: 'Selesai' },
            ].map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`relative px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap text-center cursor-pointer ${
                    active ? 'text-[#0B1320]' : 'text-[#64748B] hover:text-[#0B1320]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="monitorStatusPill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 bg-white rounded-full shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        <button
          type="button"
          onClick={() => onRefresh()}
          className="text-xs font-semibold text-[#64748B] hover:text-[#006BFF] flex items-center gap-1.5 cursor-pointer transition-colors ml-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Segarkan</span>
        </button>
      </div>

      <div className="bg-white border border-black/[0.06] rounded-[24px] overflow-hidden shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
        {filteredAttempts.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            Belum ada peserta untuk filter ini.
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-black/[0.06]">
              {filteredAttempts.map((row) => {
                const { attempt, student, examSubject, hasEssay } = row;
                const answered = Object.values(attempt.answers).filter((v) =>
                  typeof v === 'string' ? v.trim().length > 0 : typeof v === 'number'
                ).length;
                const st = STATUS_LABELS[attempt.status] ?? {
                  label: attempt.status,
                  style: 'text-[#0B1320]',
                };
                const needsEssayGrade =
                  attempt.status === 'SELESAI' &&
                  hasEssay &&
                  attempt.gradingStatus === 'MENUNGGU_KOREKSI';

                return (
                  <div key={attempt.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#0B1320] truncate">
                          {student.nama}
                        </p>
                        <p className="text-xs text-[#64748B] tabular-nums truncate">
                          {student.nisn} · {student.kelas} · {examSubject}
                        </p>
                      </div>
                      <span className={`text-xs shrink-0 ${st.style}`}>{st.label}</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] tabular-nums">
                      <span>
                        Progres {answered}/{attempt.totalQuestions} · Nilai{' '}
                        <strong className="text-[#0B1320]">
                          {attempt.score !== null ? attempt.score : '-'}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setInspectRow(row)}
                        className={`inline-flex items-center gap-1 font-semibold ${
                          attempt.tabViolations > 0 ? 'text-red-700' : 'text-[#64748B]'
                        }`}
                      >
                        <span>
                          Tab {attempt.tabViolations}/{attempt.maxViolations}
                        </span>
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {attempt.status === 'SELESAI' && hasEssay && (
                        <button
                          type="button"
                          onClick={() => openEssayGrading(row)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-full inline-flex items-center gap-1 cursor-pointer ${
                            needsEssayGrade
                              ? 'text-amber-900 bg-amber-100'
                              : 'text-[#0B1320] bg-[#F1F5F9]'
                          }`}
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>Koreksi Esai</span>
                        </button>
                      )}
                      {attempt.status === 'TERKUNCI' && (
                        <button
                          type="button"
                          disabled={busyId === attempt.id}
                          onClick={() => handleAttemptAction(row, 'unlock')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006BFF] rounded-full inline-flex items-center gap-1 cursor-pointer"
                        >
                          <LockOpen className="w-3.5 h-3.5" />
                          <span>Buka Kunci</span>
                        </button>
                      )}
                      {attempt.status === 'SEDANG_UJIAN' && (
                        <button
                          type="button"
                          disabled={busyId === attempt.id}
                          onClick={() => handleAttemptAction(row, 'force_submit')}
                          className="px-3 py-1.5 text-xs font-semibold text-[#0B1320] bg-[#F1F5F9] rounded-full cursor-pointer"
                        >
                          Paksa Selesai
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === attempt.id}
                        onClick={() => handleAttemptAction(row, 'reset')}
                        className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 rounded-full inline-flex items-center gap-1 cursor-pointer ml-auto"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5EAF0] bg-[#F8FAFC] text-xs font-bold text-[#476788]">
                  <th className="py-3.5 px-4">NISN & Nama Siswa</th>
                  <th className="py-3.5 px-4">Kelas · Ruang</th>
                  <th className="py-3.5 px-4">Mata Pelajaran</th>
                  <th className="py-3.5 px-4 text-right">Progres</th>
                  <th className="py-3.5 px-4 text-right">Pelanggaran Tab</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Nilai</th>
                  <th className="py-3.5 px-4 text-right">Tindakan Pengawas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] text-sm">
                {filteredAttempts.map((row) => {
                  const { attempt, student, examSubject, hasEssay } = row;
                  const answered = Object.values(attempt.answers).filter((v) =>
                    typeof v === 'string' ? v.trim().length > 0 : typeof v === 'number'
                  ).length;
                  const st = STATUS_LABELS[attempt.status] ?? {
                    label: attempt.status,
                    style: 'text-[#0B3558]',
                  };
                  const needsEssayGrade =
                    attempt.status === 'SELESAI' &&
                    hasEssay &&
                    attempt.gradingStatus === 'MENUNGGU_KOREKSI';

                  return (
                    <tr key={attempt.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#0B3558]">{student.nama}</p>
                        <p className="text-xs font-mono tabular-nums text-[#476788]">
                          {student.nisn}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#476788]">
                        {student.kelas} · {student.ruang}
                      </td>
                      <td className="py-3.5 px-4 text-[#0B3558] font-medium">{examSubject}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-[#0B3558]">
                        {answered}/{attempt.totalQuestions}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setInspectRow(row)}
                          className={`inline-flex items-center gap-1 font-mono tabular-nums text-xs font-semibold hover:underline cursor-pointer ${
                            attempt.tabViolations > 0 ? 'text-red-700' : 'text-[#476788]'
                          }`}
                        >
                          <span>
                            {attempt.tabViolations}/{attempt.maxViolations}
                          </span>
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <span className={st.style}>{st.label}</span>
                        {needsEssayGrade && (
                          <span className="block text-[11px] text-amber-700 mt-0.5">
                            Perlu koreksi esai
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#0B3558]">
                        {attempt.score !== null ? attempt.score : '-'}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {attempt.status === 'SELESAI' && hasEssay && (
                            <button
                              type="button"
                              onClick={() => openEssayGrading(row)}
                              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                                needsEssayGrade
                                  ? 'text-amber-900 bg-amber-100 hover:bg-amber-200'
                                  : 'text-[#0B3558] bg-[#F1F5F9] hover:bg-[#E2E8F0]'
                              }`}
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>Koreksi Esai</span>
                            </button>
                          )}
                          {attempt.status === 'TERKUNCI' && (
                            <button
                              type="button"
                              disabled={busyId === attempt.id}
                              onClick={() => handleAttemptAction(row, 'unlock')}
                              className="px-2.5 py-1.5 text-xs font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                            >
                              <LockOpen className="w-3.5 h-3.5" />
                              <span>Buka Kunci</span>
                            </button>
                          )}
                          {attempt.status === 'SEDANG_UJIAN' && (
                            <button
                              type="button"
                              disabled={busyId === attempt.id}
                              onClick={() => handleAttemptAction(row, 'force_submit')}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[#0B3558] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                            >
                              Paksa Selesai
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === attempt.id}
                            onClick={() => handleAttemptAction(row, 'reset')}
                            title="Reset sesi siswa"
                            className="p-1.5 text-[#476788] hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* Violation Log Inspector Modal */}
      <SmoothModal
        open={Boolean(inspectRow)}
        onClose={() => setInspectRow(null)}
        maxWidthClass="max-w-lg"
      >
        {inspectRow && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E5EAF0]">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                  Catatan Aktivitas &amp; Pelanggaran Tab
                </h3>
                <p className="text-xs text-[#476788] mt-0.5">
                  {inspectRow.student.nama} ·{' '}
                  <span className="font-mono tabular-nums">{inspectRow.student.nisn}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectRow(null)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inspectRow.attempt.violationLogs.length === 0 ? (
              <p className="text-sm text-[#476788] py-6 text-center">
                Tidak ada pelanggaran tercatat.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[#E5EAF0]">
                {inspectRow.attempt.violationLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start gap-3 text-xs">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#0B3558]">{log.type}</p>
                      <p className="text-[#476788] mt-0.5">{log.detail}</p>
                    </div>
                    <span className="font-mono tabular-nums text-[#476788] shrink-0">
                      {new Date(log.timestamp).toLocaleTimeString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
              {inspectRow.attempt.status === 'TERKUNCI' && (
                <button
                  type="button"
                  onClick={() => handleAttemptAction(inspectRow, 'unlock')}
                  className="px-4 py-2 text-xs font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full cursor-pointer transition-colors"
                >
                  Buka Kunci Siswa
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectRow(null)}
                className="px-4 py-2 text-xs font-semibold text-[#0B3558] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-full cursor-pointer transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </SmoothModal>

      {/* Essay Grading Modal */}
      <SmoothModal
        open={Boolean(gradingRow && gradingExam)}
        onClose={() => !savingGrades && setGradingRow(null)}
        maxWidthClass="max-w-2xl"
        panelClassName="bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 shadow-[0_24px_60px_rgba(11,19,32,0.18)] max-h-[90vh] flex flex-col space-y-5"
      >
        {gradingRow && gradingExam && (
          <>
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E5EAF0] shrink-0">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                  Koreksi Jawaban Esai
                </h3>
                <p className="text-xs text-[#476788] mt-0.5">
                  {gradingRow.student.nama} ·{' '}
                  <span className="font-mono tabular-nums">{gradingRow.student.nisn}</span> ·{' '}
                  {gradingExam.subject}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGradingRow(null)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveEssayGrades}
              className="overflow-y-auto space-y-5 pr-1 flex-1"
            >
              {gradingExam.questions
                .filter((q) => q.type === 'ESAI')
                .map((q, idx) => {
                  const maxPts = q.points || 20;
                  const studentAns = gradingRow.attempt.answers[q.id];
                  const currentInput = essayInputs[q.id] ?? { score: 0, feedback: '' };

                  return (
                    <div
                      key={q.id}
                      className="p-4 border border-[#E5EAF0] rounded-2xl space-y-3 bg-[#F8FAFC]"
                    >
                      <div className="flex items-center justify-between text-xs text-[#476788]">
                        <span className="font-bold text-[#0B3558]">
                          Soal Esai #{idx + 1}
                        </span>
                        <span className="font-mono tabular-nums">
                          Skor Maksimal: {maxPts}
                        </span>
                      </div>

                      <p className="text-sm font-medium text-[#0B3558] whitespace-pre-line">
                        {q.prompt}
                      </p>

                      {q.imageUrl && (
                        <div className="p-2 rounded-xl border border-[#E5EAF0] bg-white inline-block">
                          <img
                            src={q.imageUrl}
                            alt={`Gambar Soal Esai #${idx + 1}`}
                            className="max-h-44 w-auto rounded-lg object-contain"
                          />
                        </div>
                      )}

                      {q.essayRubric && (
                        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-[#0B3558]">
                          <span className="font-semibold text-amber-900">
                            Rubrik Guru:{' '}
                          </span>
                          {q.essayRubric}
                        </div>
                      )}

                      <div className="p-3 bg-white border border-[#E5EAF0] rounded-xl text-sm text-[#0B3558] whitespace-pre-line">
                        <p className="text-xs font-semibold text-[#476788] mb-1">
                          Jawaban Siswa:
                        </p>
                        {typeof studentAns === 'string' && studentAns.trim()
                          ? studentAns
                          : '(Siswa tidak mengisi jawaban)'}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                            Nilai (0–{maxPts})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={maxPts}
                            required
                            value={currentInput.score}
                            onChange={(e) =>
                              setEssayInputs((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...currentInput,
                                  score: Math.min(
                                    maxPts,
                                    Math.max(0, Number(e.target.value) || 0)
                                  ),
                                },
                              }))
                            }
                            className="w-full px-3 py-2 text-sm font-mono tabular-nums text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                            Catatan Koreksi (Opsional)
                          </label>
                          <input
                            type="text"
                            value={currentInput.feedback}
                            onChange={(e) =>
                              setEssayInputs((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...currentInput,
                                  feedback: e.target.value,
                                },
                              }))
                            }
                            placeholder="Catatan singkat untuk siswa..."
                            className="w-full px-3 py-2 text-sm text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setGradingRow(null)}
                  className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingGrades}
                  className="px-5 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full cursor-pointer transition-colors"
                >
                  {savingGrades ? 'Menyimpan...' : 'Simpan Nilai & Hitung Total'}
                </button>
              </div>
            </form>
          </>
        )}
      </SmoothModal>
    </div>
  );
};
