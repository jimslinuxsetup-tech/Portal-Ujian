import React, { useMemo, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { api } from '../../api';
import {
  adminDeleteTeacher,
  adminGenerateTeachers,
  adminToggleTeacherActive,
  developerDeleteSchoolAdmin,
  developerGenerateSchoolAdmins,
  developerToggleSchoolAdminActive,
} from '../../services/examFirestore';
import type { ParsedTeacherDraft, SchoolAdminAccount, TeacherAccount } from '../../types';
import { APPLE_EASE, SmoothBanner, SmoothModal } from '../MotionPrimitives';

interface TeachersPanelProps {
  isDeveloper: boolean;
  schoolAdmins: SchoolAdminAccount[];
  teachers: TeacherAccount[];
  onRefresh: () => Promise<void>;
}

export const TeachersPanel: React.FC<TeachersPanelProps> = ({
  isDeveloper,
  schoolAdmins,
  teachers,
  onRefresh,
}) => {
  const [accountSection, setAccountSection] = useState<'teacher' | 'school_admin'>('teacher');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [modalTarget, setModalTarget] = useState<'teacher' | 'school_admin'>('teacher');
  const [mode, setMode] = useState<'batch' | 'single'>('batch');

  const [batchCount, setBatchCount] = useState(3);
  const [batchNamesText, setBatchNamesText] = useState('');
  const [singleName, setSingleName] = useState('');
  const [labelField, setLabelField] = useState('');

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newlyCreatedTeachers, setNewlyCreatedTeachers] = useState<TeacherAccount[]>([]);
  const [newlyCreatedAdmins, setNewlyCreatedAdmins] = useState<SchoolAdminAccount[]>([]);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [parsedTeachers, setParsedTeachers] = useState<ParsedTeacherDraft[]>([]);

  const filteredTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter(
      (t) =>
        t.displayName.toLowerCase().includes(q) ||
        t.username.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q)
    );
  }, [teachers, search]);

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return schoolAdmins;
    return schoolAdmins.filter(
      (a) =>
        a.displayName.toLowerCase().includes(q) ||
        a.username.toLowerCase().includes(q) ||
        a.roleLabel.toLowerCase().includes(q)
    );
  }, [schoolAdmins, search]);

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleCopyAllTeachers = async (list: TeacherAccount[], id: string) => {
    const lines = list.map(
      (t, idx) =>
        `${idx + 1}. ${t.displayName}${t.subject ? ` (${t.subject})` : ''}\n   Username: ${t.username}\n   Password: ${t.generatedPassword}`
    );
    await handleCopy(lines.join('\n\n'), id);
  };

  const handleCopyAllAdmins = async (list: SchoolAdminAccount[], id: string) => {
    const lines = list.map(
      (a, idx) =>
        `${idx + 1}. ${a.displayName}${a.roleLabel ? ` (${a.roleLabel})` : ''}\n   Username: ${a.username}\n   Password: ${a.generatedPassword}`
    );
    await handleCopy(lines.join('\n\n'), id);
  };

  const toggleReveal = (uid: string) => {
    setRevealedIds((prev) => ({ ...prev, [uid]: !prev[uid] }));
  };

  const openCreateModal = (target: 'teacher' | 'school_admin') => {
    setError(null);
    setModalTarget(target);
    setMode(target === 'school_admin' ? 'single' : 'batch');
    setBatchCount(target === 'school_admin' ? 1 : 3);
    setSingleName('');
    setBatchNamesText('');
    setLabelField(target === 'school_admin' ? 'Petugas TU Sekolah' : '');
    setShowModal(true);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let count = batchCount;
      let displayNames: string[] | undefined;

      if (mode === 'single') {
        if (!singleName.trim()) {
          throw new Error(
            modalTarget === 'school_admin'
              ? 'Isi nama petugas TU terlebih dahulu.'
              : 'Isi nama guru terlebih dahulu.'
          );
        }
        count = 1;
        displayNames = [singleName.trim()];
      } else {
        const parsedNames = batchNamesText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (parsedNames.length > 0) {
          displayNames = parsedNames;
          count = parsedNames.length;
        }
      }

      if (modalTarget === 'school_admin') {
        const created = await developerGenerateSchoolAdmins({
          count,
          displayNames,
          roleLabel: labelField.trim() || 'Petugas TU Sekolah',
          existingCount: schoolAdmins.length,
        });
        setNewlyCreatedAdmins(created);
        setAccountSection('school_admin');
        setMessage(
          `${created.length} akun Admin TU berhasil dibuat. Serahkan username & password tersebut kepada petugas TU sekolah.`
        );
      } else {
        const created = await adminGenerateTeachers({
          count,
          displayNames,
          subject: labelField.trim(),
          existingCount: teachers.length,
        });
        setNewlyCreatedTeachers(created);
        setAccountSection('teacher');
        setMessage(
          `${created.length} akun guru berhasil dibuat dengan username & password otomatis.`
        );
      }

      setSingleName('');
      setBatchNamesText('');
      setLabelField('');
      await onRefresh();
      setShowModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTeacher = async (teacher: TeacherAccount) => {
    setBusy(true);
    setError(null);
    try {
      await adminToggleTeacherActive(teacher);
      setMessage(
        `Akun ${teacher.displayName} (${teacher.username}) ${
          teacher.active ? 'dinonaktifkan' : 'diaktifkan kembali'
        }.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status guru.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTeacher = async (teacher: TeacherAccount) => {
    setBusy(true);
    setError(null);
    try {
      await adminDeleteTeacher(teacher.uid);
      setMessage(`Akun guru ${teacher.displayName} (${teacher.username}) dihapus.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus akun guru.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAdmin = async (adminAcc: SchoolAdminAccount) => {
    setBusy(true);
    setError(null);
    try {
      await developerToggleSchoolAdminActive(adminAcc);
      setMessage(
        `Akun Admin TU ${adminAcc.displayName} (${adminAcc.username}) ${
          adminAcc.active ? 'dinonaktifkan' : 'diaktifkan kembali'
        }.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status Admin TU.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAdmin = async (adminAcc: SchoolAdminAccount) => {
    setBusy(true);
    setError(null);
    try {
      await developerDeleteSchoolAdmin(adminAcc.uid);
      setMessage(`Akun Admin TU ${adminAcc.displayName} (${adminAcc.username}) dihapus.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus akun Admin TU.');
    } finally {
      setBusy(false);
    }
  };

  const handleTeacherFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingFile(true);
    setError(null);
    setUploadedFileName(file.name);
    try {
      const res = await api.parseTeacherRosterFile(file);
      setParsedTeachers(res.teachers);
    } catch (err) {
      setParsedTeachers([]);
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file daftar guru.'
      );
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleDownloadTeacherTemplate = async () => {
    setError(null);
    try {
      await api.downloadRosterTemplate('teachers');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh template Excel.');
    }
  };

  const handleImportTeachersSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedTeachers.length === 0) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const created = await adminGenerateTeachers({
        count: parsedTeachers.length,
        entries: parsedTeachers,
        existingCount: teachers.length,
      });
      setNewlyCreatedTeachers(created);
      setAccountSection('teacher');
      setMessage(
        `${created.length} akun guru berhasil diimpor dan dibuatkan username & password otomatis.`
      );
      setParsedTeachers([]);
      setUploadedFileName('');
      await onRefresh();
      setShowImportModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor akun guru.');
    } finally {
      setBusy(false);
    }
  };

  const showingAdmins = isDeveloper && accountSection === 'school_admin';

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
        className="p-4"
      >
        <div className="space-y-2">
          <p>{error}</p>
          {error && error.includes('Email/Password') && (
            <p className="text-xs text-red-700">
              Buka{' '}
              <a
                href="https://console.firebase.google.com/project/idyllic-toolbox-pdrm3/authentication/providers"
                target="_blank"
                rel="noreferrer"
                className="underline font-semibold"
              >
                Firebase Console → Authentication → Sign-in method
              </a>{' '}
              lalu aktifkan <strong>Email/Password</strong> dan <strong>Anonymous</strong>.
            </p>
          )}
        </div>
      </SmoothBanner>

      {/* Newly Generated Admin TU Box */}
      <AnimatePresence>
        {newlyCreatedAdmins.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.26, ease: APPLE_EASE }}
            className="bg-[#ECF7F0] border border-[#059669]/20 rounded-[24px] p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#059669]" />
                <h3 className="text-sm font-bold text-[#0B1320]">
                  Akun Admin TU Siap Diserahkan ({newlyCreatedAdmins.length})
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyAllAdmins(newlyCreatedAdmins, 'new-admins')}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#059669] hover:bg-[#047857] rounded-full flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {copiedId === 'new-admins' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === 'new-admins' ? 'Tersalin' : 'Salin Semua'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewlyCreatedAdmins([])}
                  className="p-1.5 text-[#64748B] hover:text-[#0B1320] cursor-pointer"
                  aria-label="Tutup daftar akun Admin TU baru"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {newlyCreatedAdmins.map((a) => (
                <div
                  key={a.uid}
                  className="bg-white border border-black/[0.06] rounded-2xl p-3.5 text-xs space-y-1.5"
                >
                  <p className="font-bold text-[#0B1320] truncate">{a.displayName}</p>
                  {a.roleLabel && <p className="text-[#64748B] truncate">{a.roleLabel}</p>}
                  <div className="pt-1 font-mono text-[11px] space-y-0.5 text-[#0B1320]">
                    <p>
                      User: <span className="font-bold text-[#006BFF]">{a.username}</span>
                    </p>
                    <p>
                      Pass: <span className="font-bold text-[#059669]">{a.generatedPassword}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Newly Generated Teachers Box */}
      <AnimatePresence>
        {newlyCreatedTeachers.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.26, ease: APPLE_EASE }}
            className="bg-[#EEF4FF] border border-[#006BFF]/20 rounded-[24px] p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#006BFF]" />
                <h3 className="text-sm font-bold text-[#0B1320]">
                  Akun Guru Baru Siap Dibagikan ({newlyCreatedTeachers.length})
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyAllTeachers(newlyCreatedTeachers, 'new-all')}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {copiedId === 'new-all' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === 'new-all' ? 'Tersalin' : 'Salin Semua'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewlyCreatedTeachers([])}
                  className="p-1.5 text-[#64748B] hover:text-[#0B1320] cursor-pointer"
                  aria-label="Tutup daftar akun baru"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {newlyCreatedTeachers.map((t) => (
                <div
                  key={t.uid}
                  className="bg-white border border-black/[0.06] rounded-2xl p-3.5 text-xs space-y-1.5"
                >
                  <p className="font-bold text-[#0B1320] truncate">{t.displayName}</p>
                  {t.subject && <p className="text-[#64748B] truncate">{t.subject}</p>}
                  <div className="pt-1 font-mono text-[11px] space-y-0.5 text-[#0B1320]">
                    <p>
                      User: <span className="font-bold text-[#006BFF]">{t.username}</span>
                    </p>
                    <p>
                      Pass: <span className="font-bold text-[#059669]">{t.generatedPassword}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toolbar */}
      <div className="bg-white border border-black/[0.06] rounded-[24px] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          {isDeveloper && (
            <LayoutGroup id="staffAccountSection">
              <div className="inline-flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-full shrink-0">
                {(
                  [
                    { id: 'teacher', label: `Akun Guru (${teachers.length})` },
                    { id: 'school_admin', label: `Admin TU (${schoolAdmins.length})` },
                  ] as const
                ).map((sec) => {
                  const active = accountSection === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setAccountSection(sec.id)}
                      className={`relative px-3.5 py-1.5 text-xs font-semibold rounded-full cursor-pointer transition-colors ${
                        active ? 'text-[#0B1320]' : 'text-[#64748B] hover:text-[#0B1320]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="staffSectionPill"
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                          className="absolute inset-0 bg-white rounded-full shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{sec.label}</span>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>
          )}

          <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                showingAdmins
                  ? 'Cari nama petugas TU atau username...'
                  : 'Cari nama guru, username, atau mapel...'
              }
              className="w-full pl-10 pr-3.5 py-2 text-sm text-[#0B1320] bg-[#F8FAFC] focus:bg-white border border-[#E2E8F0] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#006BFF] focus:border-transparent transition-all"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {showingAdmins ? (
            <>
              {schoolAdmins.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleCopyAllAdmins(schoolAdmins, 'copy-all-admins')}
                  className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  {copiedId === 'copy-all-admins' ? (
                    <Check className="w-4 h-4 text-[#059669]" />
                  ) : (
                    <Copy className="w-4 h-4 text-[#059669]" />
                  )}
                  <span>
                    {copiedId === 'copy-all-admins' ? 'Tersalin' : 'Salin Akun TU'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openCreateModal('school_admin')}
                className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#059669] hover:bg-[#047857] rounded-full flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Tambah Admin TU</span>
              </button>
            </>
          ) : (
            <>
              {teachers.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleCopyAllTeachers(teachers, 'copy-all-table')}
                  className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  {copiedId === 'copy-all-table' ? (
                    <Check className="w-4 h-4 text-[#059669]" />
                  ) : (
                    <Copy className="w-4 h-4 text-[#006BFF]" />
                  )}
                  <span>
                    {copiedId === 'copy-all-table' ? 'Tersalin' : 'Salin Semua Akun'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setShowImportModal(true);
                }}
                className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Upload className="w-4 h-4 text-[#006BFF]" />
                <span>Impor File Guru</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('teacher')}
                className="flex-1 sm:flex-initial justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#006BFF] hover:bg-[#0052CC] rounded-full flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>Tambah / Generate Guru</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* List Table: Either School Admin TU (Developer view) or Teachers */}
      {showingAdmins ? (
        <div className="bg-white border border-black/[0.06] rounded-[24px] overflow-hidden shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
          <div className="px-5 py-3.5 border-b border-black/[0.06] flex items-center justify-between text-xs text-[#64748B]">
            <span className="font-semibold text-[#0B1320]">
              Daftar Akun Admin TU Sekolah (Pemegang Operasional)
            </span>
            <span className="font-mono tabular-nums">
              {filteredAdmins.length}/{schoolAdmins.length} akun
            </span>
          </div>

          {filteredAdmins.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#0B1320]">
                Belum ada akun Admin TU sekolah.
              </p>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                Klik <strong>Tambah Admin TU</strong> untuk membuatkan username &amp; password petugas TU sekolah. Petugas TU bisa langsung mengelola siswa, kode unik, akun guru, dan ujian tanpa akun Google developer.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-black/[0.06] bg-[#F8FAFC] text-xs font-bold text-[#64748B]">
                    <th className="py-3.5 px-4">Nama Petugas TU</th>
                    <th className="py-3.5 px-4">Jabatan</th>
                    <th className="py-3.5 px-4">Username</th>
                    <th className="py-3.5 px-4">Password</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] text-sm">
                  {filteredAdmins.map((a) => {
                    const revealed = Boolean(revealedIds[a.uid]);
                    const credText = `Admin TU: ${a.displayName}\nUsername: ${a.username}\nPassword: ${a.generatedPassword}`;
                    return (
                      <tr key={a.uid} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-[#0B1320]">
                          {a.displayName}
                        </td>
                        <td className="py-3.5 px-4 text-[#64748B]">
                          {a.roleLabel || 'Petugas TU Sekolah'}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-[#059669]">
                          {a.username}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-[#0B1320]">
                          <div className="inline-flex items-center gap-2">
                            <span>{revealed ? a.generatedPassword : '•••••••••'}</span>
                            <button
                              type="button"
                              onClick={() => toggleReveal(a.uid)}
                              className="p-1 text-[#64748B] hover:text-[#0B1320] cursor-pointer"
                            >
                              {revealed ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-1 text-xs font-semibold rounded-full ${
                              a.active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {a.active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopy(credText, a.uid)}
                              className="p-1.5 text-[#64748B] hover:text-[#006BFF] hover:bg-[#EBF3FF] rounded-lg cursor-pointer transition-colors"
                              title="Salin username & password"
                            >
                              {copiedId === a.uid ? (
                                <Check className="w-4 h-4 text-[#059669]" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleAdmin(a)}
                              className="p-1.5 text-[#64748B] hover:text-amber-700 hover:bg-amber-50 rounded-lg cursor-pointer transition-colors"
                              title={a.active ? 'Nonaktifkan sementara' : 'Aktifkan kembali'}
                            >
                              {a.active ? (
                                <UserX className="w-4 h-4" />
                              ) : (
                                <UserCheck className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteAdmin(a)}
                              className="p-1.5 text-[#64748B] hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                              title="Hapus akun Admin TU"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-black/[0.06] rounded-[24px] overflow-hidden shadow-[0_10px_30px_rgba(11,19,32,0.04)]">
          <div className="px-5 py-3.5 border-b border-black/[0.06] flex items-center justify-between text-xs text-[#64748B]">
            <span className="font-semibold text-[#0B1320]">Daftar Akun Guru</span>
            <span className="font-mono tabular-nums">
              {filteredTeachers.length}/{teachers.length} akun
            </span>
          </div>

          {filteredTeachers.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#0B1320]">
                Belum ada akun guru tambahan.
              </p>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                Klik <strong>Tambah / Generate Guru</strong> untuk membuat sejumlah akun guru dengan username dan password otomatis. Guru bisa langsung masuk untuk input soal, lihat soal, dan memantau ujian.
              </p>
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-black/[0.06]">
                {filteredTeachers.map((t) => {
                  const revealed = Boolean(revealedIds[t.uid]);
                  const credText = `Nama: ${t.displayName}\nUsername: ${t.username}\nPassword: ${t.generatedPassword}`;
                  return (
                    <div key={t.uid} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-[#0B1320] truncate">
                            {t.displayName}
                          </p>
                          <p className="text-xs text-[#64748B]">
                            {t.subject || 'Semua Mata Pelajaran'}
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-full shrink-0 ${
                            t.active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {t.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-mono space-y-1">
                        <p>Username: {t.username}</p>
                        <p>Password: {revealed ? t.generatedPassword : '•••••••••'}</p>
                      </div>

                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleReveal(t.uid)}
                          className="p-2 text-[#64748B] hover:text-[#0B1320] rounded-full cursor-pointer"
                          title="Lihat/Sembunyikan Password"
                        >
                          {revealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy(credText, t.uid)}
                          className="p-2 text-[#64748B] hover:text-[#006BFF] rounded-full cursor-pointer"
                          title="Salin Kredensial"
                        >
                          {copiedId === t.uid ? (
                            <Check className="w-4 h-4 text-[#059669]" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleTeacher(t)}
                          className="p-2 text-[#64748B] hover:text-amber-700 rounded-full cursor-pointer"
                          title={t.active ? 'Nonaktifkan' : 'Aktifkan'}
                        >
                          {t.active ? (
                            <UserX className="w-4 h-4" />
                          ) : (
                            <UserCheck className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteTeacher(t)}
                          className="p-2 text-[#64748B] hover:text-red-700 rounded-full cursor-pointer"
                          title="Hapus akun guru"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-black/[0.06] bg-[#F8FAFC] text-xs font-bold text-[#64748B]">
                      <th className="py-3.5 px-4">Nama Guru</th>
                      <th className="py-3.5 px-4">Mapel</th>
                      <th className="py-3.5 px-4">Username</th>
                      <th className="py-3.5 px-4">Password</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] text-sm">
                    {filteredTeachers.map((t) => {
                      const revealed = Boolean(revealedIds[t.uid]);
                      const credText = `Nama: ${t.displayName}\nUsername: ${t.username}\nPassword: ${t.generatedPassword}`;
                      return (
                        <tr key={t.uid} className="hover:bg-[#F8FAFC] transition-colors">
                          <td className="py-3.5 px-4 font-semibold text-[#0B1320]">
                            {t.displayName}
                          </td>
                          <td className="py-3.5 px-4 text-[#64748B]">
                            {t.subject || 'Semua Mapel'}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-semibold text-[#006BFF]">
                            {t.username}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-[#0B1320]">
                            <div className="inline-flex items-center gap-2">
                              <span>{revealed ? t.generatedPassword : '•••••••••'}</span>
                              <button
                                type="button"
                                onClick={() => toggleReveal(t.uid)}
                                className="p-1 text-[#64748B] hover:text-[#0B1320] cursor-pointer"
                                title="Lihat/Sembunyikan Password"
                              >
                                {revealed ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2.5 py-1 text-xs font-semibold rounded-full ${
                                t.active
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }`}
                            >
                              {t.active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleCopy(credText, t.uid)}
                                className="p-1.5 text-[#64748B] hover:text-[#006BFF] hover:bg-[#EBF3FF] rounded-lg cursor-pointer transition-colors"
                                title="Salin username & password"
                              >
                                {copiedId === t.uid ? (
                                  <Check className="w-4 h-4 text-[#059669]" />
                                ) : (
                                  <Copy className="w-4 h-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleTeacher(t)}
                                className="p-1.5 text-[#64748B] hover:text-amber-700 hover:bg-amber-50 rounded-lg cursor-pointer transition-colors"
                                title={t.active ? 'Nonaktifkan sementara' : 'Aktifkan kembali'}
                              >
                                {t.active ? (
                                  <UserX className="w-4 h-4" />
                                ) : (
                                  <UserCheck className="w-4 h-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteTeacher(t)}
                                className="p-1.5 text-[#64748B] hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                                title="Hapus akun guru"
                              >
                                <Trash2 className="w-4 h-4" />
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
      )}

      {/* Generate / Add Staff Account Modal */}
      <SmoothModal
        open={showModal}
        onClose={() => !busy && setShowModal(false)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
            <h3 className="text-lg font-extrabold text-[#0B1320] font-display">
              {modalTarget === 'school_admin'
                ? 'Buat Akun Admin TU Sekolah'
                : 'Buat Akun Guru Otomatis'}
            </h3>
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="p-1 text-[#64748B] hover:text-[#0B1320] cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <LayoutGroup id="staffGenerateMode">
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-full text-xs font-semibold">
              {(
                [
                  { id: 'batch', label: 'Generate Banyak' },
                  {
                    id: 'single',
                    label: modalTarget === 'school_admin' ? 'Tambah 1 Petugas' : 'Tambah 1 Guru',
                  },
                ] as const
              ).map((m) => {
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`relative py-2 rounded-full cursor-pointer transition-colors ${
                      active ? 'text-[#0B1320]' : 'text-[#64748B] hover:text-[#0B1320]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="staffGenerateModePill"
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

          <form onSubmit={handleGenerate} className="space-y-3.5">
            {mode === 'batch' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1320] mb-1">
                    {modalTarget === 'school_admin'
                      ? 'Jumlah Akun Admin TU (1–10)'
                      : 'Jumlah Akun Guru (1–25)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={modalTarget === 'school_admin' ? 10 : 25}
                    value={batchCount}
                    onChange={(e) =>
                      setBatchCount(
                        Math.max(
                          1,
                          Math.min(modalTarget === 'school_admin' ? 10 : 25, Number(e.target.value) || 1)
                        )
                      )
                    }
                    disabled={batchNamesText.trim().length > 0}
                    className="w-full px-3.5 py-2 text-sm font-mono text-[#0B1320] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1320] mb-1">
                    Daftar Nama (Opsional, 1 nama per baris)
                  </label>
                  <textarea
                    rows={4}
                    value={batchNamesText}
                    onChange={(e) => setBatchNamesText(e.target.value)}
                    placeholder={
                      modalTarget === 'school_admin'
                        ? 'Staf TU 1\nStaf TU 2'
                        : 'Pak Budi Santoso\nBu Siti Aminah\nPak Ahmad Fauzi'
                    }
                    className="w-full p-3 text-sm text-[#0B1320] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-[#0B1320] mb-1">
                  {modalTarget === 'school_admin' ? 'Nama Petugas TU' : 'Nama Guru'}
                </label>
                <input
                  type="text"
                  required
                  value={singleName}
                  onChange={(e) => setSingleName(e.target.value)}
                  placeholder={
                    modalTarget === 'school_admin'
                      ? 'Contoh: Bapak Hendra (Tata Usaha)'
                      : 'Contoh: Bu Rina Kusuma, S.Pd'
                  }
                  className="w-full px-3.5 py-2 text-sm text-[#0B1320] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#0B1320] mb-1">
                {modalTarget === 'school_admin'
                  ? 'Jabatan / Bagian (Opsional)'
                  : 'Keterangan Mapel (Opsional)'}
              </label>
              <input
                type="text"
                value={labelField}
                onChange={(e) => setLabelField(e.target.value)}
                placeholder={
                  modalTarget === 'school_admin'
                    ? 'Petugas TU Sekolah'
                    : 'Contoh: Matematika / Semua Mapel'
                }
                className="w-full px-3.5 py-2 text-sm text-[#0B1320] border border-[#D0D7DE] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006BFF]"
              />
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#475569] leading-relaxed">
              Username dibuat ringkas sesuai nama (mis.{' '}
              <span className="font-mono font-semibold text-[#0B1320]">
                {modalTarget === 'school_admin' ? 'tu-hendra01' : 'guru-budi01'}
              </span>
              ) dengan password mudah diingat seperti{' '}
              <span className="font-mono font-semibold text-[#059669]">Pintar42</span>.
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
                className={`px-4 py-2 text-sm font-semibold text-white rounded-full cursor-pointer transition-colors disabled:bg-slate-300 ${
                  modalTarget === 'school_admin'
                    ? 'bg-[#059669] hover:bg-[#047857]'
                    : 'bg-[#006BFF] hover:bg-[#0052CC]'
                }`}
              >
                {busy ? 'Membuat Akun...' : 'Generate Sekarang'}
              </motion.button>
            </div>
          </form>
        </div>
      </SmoothModal>

      {/* Import Teacher File Modal */}
      <SmoothModal
        open={showImportModal}
        onClose={() => !busy && setShowImportModal(false)}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E5EAF0]">
            <h3 className="text-lg font-extrabold text-[#0B1320] font-display">
              Impor Daftar Guru (Excel / Word / PDF)
            </h3>
            <button
              type="button"
              onClick={() => setShowImportModal(false)}
              className="p-1 text-[#64748B] hover:text-[#0B1320] cursor-pointer transition-colors"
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

          <form onSubmit={handleImportTeachersSubmit} className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#475569]">
                  Unggah file <strong>.xlsx</strong>, <strong>.docx</strong>, <strong>.pdf</strong>, atau <strong>.csv</strong> berisi nama &amp; mapel guru. Username &amp; password mudah diingat akan dibuatkan otomatis.
                </p>
                <button
                  type="button"
                  onClick={handleDownloadTeacherTemplate}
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
                    ? 'Membaca daftar guru...'
                    : uploadedFileName
                    ? `File: ${uploadedFileName} (klik untuk ganti)`
                    : 'Pilih File Excel (.xlsx), Word (.docx), PDF, atau CSV'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.docx,.doc,.pdf,.csv,.txt"
                  onChange={handleTeacherFileUpload}
                  disabled={parsingFile || busy}
                  className="sr-only"
                />
              </label>
            </div>

            {parsedTeachers.length > 0 && (
              <div className="border border-black/[0.06] rounded-2xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-black/[0.06] flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0B1320]">
                    Preview Terdeteksi ({parsedTeachers.length} guru)
                  </span>
                  <span className="text-[#64748B]">Bisa diedit sebelum generate</span>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-black/[0.06]">
                  {parsedTeachers.map((t, idx) => (
                    <div key={idx} className="p-2.5 flex items-center gap-2 text-xs">
                      <input
                        type="text"
                        value={t.displayName}
                        onChange={(e) =>
                          setParsedTeachers((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, displayName: e.target.value } : row
                            )
                          )
                        }
                        placeholder="Nama Guru"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] font-semibold text-[#0B1320]"
                      />
                      <input
                        type="text"
                        value={t.subject}
                        onChange={(e) =>
                          setParsedTeachers((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, subject: e.target.value } : row
                            )
                          )
                        }
                        placeholder="Mapel (opsional)"
                        className="w-36 sm:w-44 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-[#475569]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setParsedTeachers((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1.5 text-[#64748B] hover:text-red-700 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E5EAF0]">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 text-sm font-semibold text-[#0B1320] bg-white border border-[#D0D7DE] rounded-full hover:bg-[#F8FAFC] cursor-pointer transition-colors"
              >
                Batal
              </button>
              <motion.button
                type="submit"
                disabled={busy || parsingFile || parsedTeachers.length === 0}
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                transition={{ duration: 0.14, ease: APPLE_EASE }}
                className="px-4 py-2 text-sm font-bold text-white bg-[#006BFF] hover:bg-[#0052CC] disabled:bg-slate-300 rounded-full cursor-pointer transition-colors"
              >
                {busy
                  ? 'Membuat Akun...'
                  : `Generate ${parsedTeachers.length} Akun Guru`}
              </motion.button>
            </div>
          </form>
        </div>
      </SmoothModal>
    </div>
  );
};
