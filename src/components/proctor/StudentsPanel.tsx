import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  adminCreateStudent,
  adminDeleteStudent,
  adminImportStudentsBulk,
  adminSyncAllStudentUniqueCodes,
  adminUpdateStudent,
  extractGradePrefix,
  generateStudentUniqueCode,
} from '../../services/examFirestore';
import type { Student } from '../../types';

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
  const [csvText, setCsvText] = useState(
    '0094812091,Dina Kartika,IX A,Lab Komputer 1,P\n0094812092,Galih Prakoso,IX B,Lab Komputer 2,L'
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
    setForm({
      ...EMPTY_FORM,
      kodeUnik: generateStudentUniqueCode(EMPTY_FORM.kelas),
    });
    setError(null);
    setShowModal(true);
  };

  const openEdit = (stu: Student) => {
    setEditingStudent(stu);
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

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const rows = lines
        .filter((l) => !l.toLowerCase().startsWith('nisn,'))
        .map((line) => {
          const cols = line.split(',').map((c) => c.trim());
          return {
            nisn: cols[0] || '',
            nama: cols[1] || '',
            kelas: cols[2] || 'IX A',
            ruang: cols[3] || 'Lab Komputer 1',
            jenisKelamin: cols[4] === 'P' ? 'P' : 'L',
            kodeUnik: cols[5] || '',
          };
        });
      const res = await adminImportStudentsBulk(rows);
      setMessage(
        `Impor selesai: ${res.added} siswa ditambahkan (kode unik otomatis terisi), ${res.skipped} dilewati.`
      );
      await onRefresh();
      setShowImport(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor CSV.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-5">
      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between">
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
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

          <div className="grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-full w-full sm:w-auto shrink-0">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'VII', label: 'VII' },
              { id: 'VIII', label: 'VIII' },
              { id: 'IX', label: 'IX' },
            ].map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGradeFilter(g.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-full cursor-pointer transition-colors text-center whitespace-nowrap ${
                  gradeFilter === g.id
                    ? 'bg-white text-[#0B1320] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0B1320]'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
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
                setShowImport(true);
              }}
              className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4 text-[#006BFF]" />
              <span>Impor CSV</span>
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
      {showModal && !readOnly && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B1320]/50 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-md w-full bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_20px_50px_rgba(11,19,32,0.18)]">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
              <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                {editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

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
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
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
                  onChange={(e) => setForm({ ...form, nama: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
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
                    onChange={(e) => setForm({ ...form, kelas: e.target.value })}
                    placeholder="IX A"
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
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
                    className="w-full px-3.5 py-2 text-sm text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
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
                    Kode Unik Siswa
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={form.kodeUnik}
                      onChange={(e) =>
                        setForm({ ...form, kodeUnik: e.target.value.toUpperCase() })
                      }
                      className="w-full px-3 py-2 text-sm font-mono uppercase text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          kodeUnik: generateStudentUniqueCode(prev.kelas),
                        }))
                      }
                      className="px-2.5 py-2 text-xs font-semibold text-[#006BFF] bg-[#EEF4FF] hover:bg-[#DCEBFF] rounded-xl cursor-pointer shrink-0"
                      title="Generate kode unik baru"
                    >
                      <Sparkles className="w-4 h-4" />
                    </button>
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
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full cursor-pointer transition-colors"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {showImport && !readOnly && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B1320]/50 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
        >
          <div className="max-w-lg w-full bg-white border border-black/[0.06] rounded-[28px] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_20px_50px_rgba(11,19,32,0.18)]">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
              <h3 className="text-lg font-extrabold text-[#0B3558] font-display">
                Impor Siswa (CSV)
              </h3>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="p-1 text-[#476788] hover:text-[#0B3558] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCsvImport} className="space-y-4">
              <div className="text-xs text-[#476788] space-y-1">
                <p>
                  Format kolom:{' '}
                  <span className="font-mono text-[#0B3558] font-semibold">
                    NISN,Nama,Kelas,Ruang,JK(L/P),KodeUnik(Opsional)
                  </span>
                </p>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileUpload}
                  className="block w-full text-xs text-[#476788] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#BFDBFE] file:text-xs file:font-semibold file:text-[#006BFF] file:bg-[#EBF3FF] hover:file:bg-[#DCEBFF] mt-2"
                />
              </div>

              <textarea
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full p-3 text-xs font-mono text-[#0B3558] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-[#006BFF]"
              />

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 text-sm font-semibold text-[#0B3558] bg-white border border-[#D0D7DE] rounded-xl hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-xl cursor-pointer transition-colors"
                >
                  {busy ? 'Mengimpor...' : 'Proses Impor CSV'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
