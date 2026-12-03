import React, { useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../../api';
import {
  adminCreateStudent,
  adminDeleteStudent,
  adminImportStudentsBulk,
  adminSyncAllStudentUniqueCodes,
  adminUpdateStudent,
  extractGradePrefix,
  generateStudentUniqueCode,
} from '../../services/examFirestore';
import type { ParsedStudentDraft, Student } from '../../types';
import { APPLE_EASE, SmoothBanner, SmoothModal } from '../MotionPrimitives';

interface StudentsPanelProps {
  students: Student[];
  readOnly?: boolean;
  onRefresh: () => Promise<void>;
}

const EMPTY_FORM = {
  nisn: '',
  nama: '',
  kelas: 'IX A',
  ruang: 'Lab Komputer 1',
  jenisKelamin: 'L' as 'L' | 'P',
  kodeUnik: '',
};

export const StudentsPanel: React.FC<StudentsPanelProps> = ({
  students,
  readOnly = false,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showImport, setShowImport] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'csv'>('file');
  const [parsedStudents, setParsedStudents] = useState<ParsedStudentDraft[]>([]);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [parsingFile, setParsingFile] = useState(false);
  const [csvText, setCsvText] = useState(
    '0094812091,Dina Kartika,IX A,Lab Komputer 1,P\n0094812092,Galih Prakoso,IX B,Lab Komputer 2,L'
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);

  const hasLegacyCodes = useMemo(
    () =>
      students.some(
        (s) => !s.kodeUnik || s.kodeUnik.trim().length < 4 || s.kodeUnik === '123456'
      ),
    [students]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      const kelasStr = String(s.kelas ?? '');
      const namaStr = String(s.nama ?? '');
      const nisnStr = String(s.nisn ?? '');
      const codeStr = String(s.kodeUnik ?? s.pin ?? '').toLowerCase();
      if (gradeFilter !== 'ALL' && extractGradePrefix(kelasStr) !== gradeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        namaStr.toLowerCase().includes(q) ||
        nisnStr.includes(q) ||
        kelasStr.toLowerCase().includes(q) ||
        codeStr.includes(q)
      );
    });
  }, [students, search, gradeFilter]);

  const handleCopyCode = async (code: string, id: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
    } catch {
      // ignore clipboard error
    }
  };

  const openCreate = () => {
    setEditingStudent(null);
    setCodeManuallyEdited(false);
    setForm({
      ...EMPTY_FORM,
      kodeUnik: generateStudentUniqueCode(EMPTY_FORM.kelas, EMPTY_FORM.nama),
    });
    setError(null);
    setShowModal(true);
  };

  const openEdit = (stu: Student) => {
    setEditingStudent(stu);
    setCodeManuallyEdited(true);
    setForm({
      nisn: stu.nisn,
      nama: stu.nama,
      kelas: stu.kelas,
      ruang: stu.ruang,
      jenisKelamin: stu.jenisKelamin,
      kodeUnik: (stu.kodeUnik || stu.pin || '').toUpperCase(),
    });
    setError(null);
    setShowModal(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cleanCode = form.kodeUnik.trim().toUpperCase();
      if (editingStudent) {
        await adminUpdateStudent(editingStudent, {
          ...form,
          kodeUnik: cleanCode,
          pin: cleanCode,
        });
        setMessage('Data siswa & kode unik berhasil diperbarui.');
      } else {
        await adminCreateStudent({
          ...form,
          kodeUnik: cleanCode,
          pin: cleanCode,
        });
        setMessage('Siswa baru berhasil ditambahkan beserta kode uniknya.');
      }
      await onRefresh();
      setShowModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data siswa.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (stu: Student) => {
    setBusy(true);
    setError(null);
    try {
      await adminDeleteStudent(stu.id);
      setMessage(`Data siswa ${stu.nama} dihapus.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus siswa.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncLegacyCodes = async () => {
    setBusy(true);
    setError(null);
    try {
      const count = await adminSyncAllStudentUniqueCodes(students);
      setMessage(
        count > 0
          ? `${count} kode unik siswa berhasil dibuat & disinkronkan.`
          : 'Semua kode unik siswa sudah sinkron.'
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyinkronkan kode unik siswa.');
    } finally {
      setBusy(false);
    }
  };

  const handleRosterFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingFile(true);
    setError(null);
    setUploadedFileName(file.name);
    try {
      const res = await api.parseStudentRosterFile(file);
      setParsedStudents(res.students);
    } catch (err) {
      setParsedStudents([]);
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file siswa. Pastikan format file valid.'
      );
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let rows: ParsedStudentDraft[] = [];
      if (importMode === 'file') {
        if (parsedStudents.length === 0) {
          throw new Error('Unggah file Excel, Word, PDF, atau CSV yang berisi data siswa terlebih dahulu.');
        }
        rows = parsedStudents;
      } else {
        const lines = csvText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        rows = lines
          .filter((l) => !l.toLowerCase().startsWith('nisn,'))
          .map((line) => {
            const cols = line.split(/[,;]/).map((c) => c.trim());
            return {
              nisn: cols[0] || '',
              nama: cols[1] || '',
              kelas: cols[2] || 'IX A',
              ruang: cols[3] || 'Lab Komputer 1',
              jenisKelamin: cols[4]?.toUpperCase() === 'P' ? 'P' : 'L',
              kodeUnik: cols[5] || '',
            };
          });
      }
      const res = await adminImportStudentsBulk(rows);
      if (res.added === 0) {
        setError(
          `Tidak ada siswa baru ditambahkan (${res.skipped} baris dilewati karena NISN sudah terdaftar atau belum valid 6–15 digit angka).`
        );
        return;
      }
      setMessage(
        `Impor selesai: ${res.added} siswa ditambahkan (kode unik otomatis terisi)${
          res.skipped > 0 ? `, ${res.skipped} dilewati (duplikat/tidak valid)` : ''
        }.`
      );
      await onRefresh();
      setParsedStudents([]);
      setUploadedFileName('');
      setShowImport(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor data siswa.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTemplate = async () => {
    setError(null);
    try {
      await api.downloadRosterTemplate('students');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh template Excel.');
    }
  };

  return (
    <div className="space-y-5">
      <SmoothBanner
        show={Boolean(message)}
        variant="success"
        onDismiss={() => setMessage(null)}
      >
        {message}
      </SmoothBanner>

      <SmoothBanner
        show={Boolean(error)}
        variant="error"
        onDismiss={() => setError(null)}
      >
        {error}
      </SmoothBanner>

      {!readOnly && hasLegacyCodes && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-amber-900">
            Sebagian data siswa masih memakai PIN lama. Klik <strong>Sinkronkan Kode Unik</strong> agar semua siswa bisa login hanya dengan Kode Unik.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleSyncLegacyCodes}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1320] hover:bg-[#1E293B] rounded-full flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span>Sinkronkan Kode Unik</span>
          </button>
        </div>
      )}

      {/* Search & Toolbar */}
      <div className="bg-white border border-black/[0.06] rounded-[24px] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode unik, NISN, nama, atau kelas..."
              className="w-full pl-10 pr-3.5 py-2 text-sm text-[#0B1320] bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-transparent transition-all"
            />
          </div>

          <LayoutGroup id="studentsGradeFilter">
            <div className="grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-full w-full sm:w-auto shrink-0">
              {[
                { id: 'ALL', label: 'Semua' },
                { id: 'VII', label: 'VII' },
                { id: 'VIII', label: 'VIII' },
                { id: 'IX', label: 'IX' },
              ].map((g) => {
                const active = gradeFilter === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGradeFilter(g.id)}
                    className={`relative px-3 py-1.5 text-xs font-semibold rounded-full cursor-pointer transition-colors text-center whitespace-nowrap ${
                      active ? 'text-[#0B1320]' : 'text-[#64748B] hover:text-[#0B1320]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="studentsGradePill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 bg-white rounded-full shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{g.label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>

        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={handleSyncLegacyCodes}
              className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              title="Pastikan semua kode unik siswa tersinkron"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#059669] ${busy ? 'animate-spin' : ''}`} />
              <span>Sinkron Kode</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setImportMode('file');
                setShowImport(true);
              }}
              className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4 text-[#006BFF]" />
              <span>Impor File</span>
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Siswa</span>
            </button>
          </div>
        ) : (
          <span className="text-xs font-medium text-[#64748B] shrink-0">
            Mode lihat (kelola data induk oleh Admin Utama)
          </span>
        )}
      </div>

      {/* Students Table */}
      <div className="bg-white border border-black/[0.06] rounded-[24px] overflow-hidden shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
        <div className="px-5 py-3.5 border-b border-black/[0.06] flex items-center justify-between text-xs text-[#64748B]">
          <span className="font-semibold text-[#0B1320]">Data Siswa &amp; Kode Unik Ujian</span>
          <span className="font-mono tabular-nums">
            {filtered.length}/{students.length} siswa
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            Tidak ada data siswa yang cocok.
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-black/[0.06]">
              {filtered.map((stu) => {
                const code = (stu.kodeUnik || stu.pin || '').toUpperCase();
                return (
                  <div key={stu.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold text-sm text-[#0B1320] truncate">
                        {stu.nama}
                      </p>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        NISN {stu.nisn} · {stu.kelas} · {stu.jenisKelamin}
                      </p>
                      <div className="flex items-center gap-2 pt-0.5">
                        <span className="text-xs text-[#64748B] truncate">{stu.ruang}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyCode(code, stu.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF4FF] text-[#006BFF] font-mono text-xs font-bold cursor-pointer"
                        >
                          <span>{code}</span>
                          {copiedId === stu.id ? (
                            <Check className="w-3 h-3 text-[#059669]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                    {!readOnly && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEdit(stu)}
                          className="p-2 text-[#64748B] hover:text-[#006BFF] hover:bg-[#EBF3FF] rounded-full cursor-pointer transition-colors"
                          title="Edit siswa"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDelete(stu)}
                          className="p-2 text-[#64748B] hover:text-red-700 hover:bg-red-50 rounded-full cursor-pointer transition-colors"
                          title="Hapus siswa"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-black/[0.06] bg-[#F8FAFC] text-xs font-bold text-[#64748B]">
                    <th className="py-3.5 px-4">Kode Unik</th>
                    <th className="py-3.5 px-4">NISN</th>
                    <th className="py-3.5 px-4">Nama Lengkap</th>
                    <th className="py-3.5 px-4">Kelas</th>
                    <th className="py-3.5 px-4">Ruang Lab</th>
                    <th className="py-3.5 px-4">L/P</th>
                    {!readOnly && <th className="py-3.5 px-4 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] text-sm">
                  {filtered.map((stu) => {
                    const code = (stu.kodeUnik || stu.pin || '').toUpperCase();
                    return (
                      <tr key={stu.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => handleCopyCode(code, stu.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF4FF] hover:bg-[#DCEBFF] text-[#006BFF] font-mono text-xs font-bold cursor-pointer transition-colors"
                            title="Salin kode unik siswa"
                          >
                            <span>{code}</span>
                            {copiedId === stu.id ? (
                              <Check className="w-3 h-3 text-[#059669]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-[#0B1320]">
                          {stu.nisn}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-[#0B1320]">{stu.nama}</td>
                        <td className="py-3.5 px-4 text-[#0B1320]">{stu.kelas}</td>
                        <td className="py-3.5 px-4 text-[#64748B]">{stu.ruang}</td>
                        <td className="py-3.5 px-4 text-[#64748B]">{stu.jenisKelamin}</td>
                        {!readOnly && (
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEdit(stu)}
                                className="p-1.5 text-[#64748B] hover:text-[#006BFF] hover:bg-[#EBF3FF] rounded-lg cursor-pointer transition-colors"
                                title="Edit siswa"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDelete(stu)}
                                className="p-1.5 text-[#64748B] hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                                title="Hapus siswa"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Student Modal */}
      <SmoothModal
        open={showModal && !readOnly}
        onClose={() => !busy && setShowModal(false)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
            <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
              {editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
            </h3>
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <SmoothBanner
            show={Boolean(error)}
            variant="error"
            onDismiss={() => setError(null)}
          >
            {error}
          </SmoothBanner>

          <form onSubmit={handleSaveStudent} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                NISN (6–15 digit angka)
              </label>
              <input
                type="text"
                required
                value={form.nisn}
                onChange={(e) => setForm({ ...form, nisn: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF] transition-all"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                Nama Lengkap Siswa
              </label>
              <input
                type="text"
                required
                value={form.nama}
                onChange={(e) => {
                  const nextNama = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    nama: nextNama,
                    kodeUnik:
                      !editingStudent && !codeManuallyEdited
                        ? generateStudentUniqueCode(prev.kelas, nextNama)
                        : prev.kodeUnik,
                  }));
                }}
                className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF] transition-all"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Kelas
                </label>
                <input
                  type="text"
                  required
                  value={form.kelas}
                  onChange={(e) => {
                    const nextKelas = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      kelas: nextKelas,
                      kodeUnik:
                        !editingStudent && !codeManuallyEdited
                          ? generateStudentUniqueCode(nextKelas, prev.nama)
                          : prev.kodeUnik,
                    }));
                  }}
                  placeholder="IX A"
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF] transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Ruang Ujian
                </label>
                <input
                  type="text"
                  required
                  value={form.ruang}
                  onChange={(e) => setForm({ ...form, ruang: e.target.value })}
                  placeholder="Lab Komputer 1"
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF] transition-all"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Jenis Kelamin
                </label>
                <select
                  value={form.jenisKelamin}
                  onChange={(e) =>
                    setForm({ ...form, jenisKelamin: e.target.value === 'P' ? 'P' : 'L' })
                  }
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                >
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B3558] mb-1">
                  Kode Unik Siswa (Mudah Diingat)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    required
                    value={form.kodeUnik}
                    onChange={(e) => {
                      setCodeManuallyEdited(true);
                      setForm({ ...form, kodeUnik: e.target.value.toUpperCase() });
                    }}
                    className="w-full px-3 py-2 text-sm font-mono uppercase text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                  />
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.04 }}
                    whileTap={{ scale: 0.94 }}
                    transition={{ duration: 0.14, ease: APPLE_EASE }}
                    onClick={() => {
                      setCodeManuallyEdited(false);
                      setForm((prev) => ({
                        ...prev,
                        kodeUnik: generateStudentUniqueCode(prev.kelas, prev.nama),
                      }));
                    }}
                    className="px-2.5 py-2 text-xs font-semibold text-[#006BFF] bg-[#EEF4FF] hover:bg-[#DCEBFF] rounded-xl cursor-pointer shrink-0 transition-colors"
                    title="Generate kode unik baru yang mudah diingat"
                  >
                    <Sparkles className="w-4 h-4" />
                  </motion.button>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EAF0]">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] cursor-pointer transition-colors"
              >
                Batal
              </button>
              <motion.button
                type="submit"
                disabled={busy}
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                transition={{ duration: 0.14, ease: APPLE_EASE }}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full cursor-pointer transition-colors"
              >
                {busy ? 'Menyimpan...' : 'Simpan Data'}
              </motion.button>
            </div>
          </form>
        </div>
      </SmoothModal>

      {/* Bulk File / CSV Import Modal */}
      <SmoothModal
        open={showImport && !readOnly}
        onClose={() => !busy && setShowImport(false)}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
            <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
              Impor Data Siswa (Excel / Word / PDF / CSV)
            </h3>
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <LayoutGroup id="studentImportMode">
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-full text-xs font-semibold">
              {(
                [
                  { id: 'file', label: 'Upload Excel / Word / PDF' },
                  { id: 'csv', label: 'Tempel Teks CSV' },
                ] as const
              ).map((m) => {
                const active = importMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setImportMode(m.id)}
                    className={`relative py-2 rounded-full cursor-pointer transition-colors ${
                      active ? 'text-[#0B1320]' : 'text-[#64748B] hover:text-[#0B1320]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="studentImportModePill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 bg-white rounded-full shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          <SmoothBanner
            show={Boolean(error)}
            variant="error"
            onDismiss={() => setError(null)}
          >
            {error}
          </SmoothBanner>

          <form onSubmit={handleImportSubmit} className="space-y-4">
            {importMode === 'file' ? (
              <>
                <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#475569]">
                      Mendukung file <strong>.xlsx</strong>, <strong>.docx</strong> (tabel/daftar), <strong>.pdf</strong>, dan <strong>.csv</strong>. Kode Unik mudah diingat otomatis dibuat dari nama &amp; kelas siswa jika dikosongkan.
                    </p>
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className="px-3 py-1.5 text-xs font-semibold text-[#006BFF] bg-[#EEF4FF] hover:bg-[#DCEBFF] rounded-full inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Template Excel</span>
                    </button>
                  </div>

                  <label className="flex items-center justify-center gap-2.5 px-4 py-4 rounded-2xl border-2 border-dashed border-[#CBD5E1] hover:border-[#006BFF] bg-white cursor-pointer transition-colors text-xs sm:text-sm font-semibold text-[#0B1320]">
                    <FileSpreadsheet className="w-5 h-5 text-[#006BFF] shrink-0" />
                    <span>
                      {parsingFile
                        ? 'Membaca file siswa...'
                        : uploadedFileName
                        ? `File: ${uploadedFileName} (klik untuk ganti)`
                        : 'Pilih File Excel (.xlsx), Word (.docx), PDF, atau CSV'}
                    </span>
                    <input
                      type="file"
                      accept=".xlsx,.xls,.docx,.doc,.pdf,.csv,.txt"
                      onChange={handleRosterFileUpload}
                      disabled={parsingFile || busy}
                      className="sr-only"
                    />
                  </label>
                </div>

                {parsedStudents.length > 0 && (
                  <div className="border border-black/[0.06] rounded-2xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-black/[0.06] flex items-center justify-between text-xs">
                      <span className="font-bold text-[#0B1320]">
                        Preview Terdeteksi ({parsedStudents.length} siswa)
                      </span>
                      <span className="text-[#64748B]">Periksa sebelum simpan</span>
                    </div>
                    <div className="max-h-60 overflow-y-auto overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-white border-b border-black/[0.06] text-[#64748B]">
                            <th className="py-2 px-3">NISN</th>
                            <th className="py-2 px-3">Nama</th>
                            <th className="py-2 px-3">Kelas</th>
                            <th className="py-2 px-3">Ruang</th>
                            <th className="py-2 px-3">L/P</th>
                            <th className="py-2 px-2 text-right">Hapus</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06]">
                          {parsedStudents.map((stu, idx) => (
                            <tr key={`${stu.nisn}-${idx}`}>
                              <td className="py-2 px-3 font-mono">{stu.nisn}</td>
                              <td className="py-2 px-3 font-semibold text-[#0B1320]">{stu.nama}</td>
                              <td className="py-2 px-3">{stu.kelas}</td>
                              <td className="py-2 px-3 text-[#64748B]">{stu.ruang}</td>
                              <td className="py-2 px-3">{stu.jenisKelamin}</td>
                              <td className="py-2 px-2 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setParsedStudents((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="p-1 text-[#64748B] hover:text-red-700 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="text-xs text-[#476788] space-y-1">
                  <p>
                    Format kolom:{' '}
                    <span className="font-mono text-[#0B3558] font-semibold">
                      NISN,Nama,Kelas,Ruang,JK(L/P),KodeUnik(Opsional)
                    </span>
                  </p>
                </div>

                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  className="w-full p-3 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                />
              </>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E5EAF0]">
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] cursor-pointer transition-colors"
              >
                Batal
              </button>
              <motion.button
                type="submit"
                disabled={busy || parsingFile || (importMode === 'file' && parsedStudents.length === 0)}
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                transition={{ duration: 0.14, ease: APPLE_EASE }}
                className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-slate-300 rounded-full cursor-pointer transition-colors"
              >
                {busy
                  ? 'Mengimpor...'
                  : importMode === 'file'
                  ? `Simpan ${parsedStudents.length} Siswa`
                  : 'Proses Impor CSV'}
              </motion.button>
            </div>
          </form>
        </div>
      </SmoothModal>
    </div>
  );
};
