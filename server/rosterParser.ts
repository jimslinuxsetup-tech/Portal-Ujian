import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import type { ParsedStudentDraft, ParsedTeacherDraft } from '../src/types';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripHtml(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHtmlTables(html: string): string[][][] {
  const tables: string[][][] = [];
  const tableMatches = html.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];
  for (const tbl of tableMatches) {
    const rows: string[][] = [];
    const trMatches = tbl.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];
    for (const tr of trMatches) {
      const cells: string[] = [];
      const cellMatches = tr.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) ?? [];
      for (const cell of cellMatches) {
        cells.push(stripHtml(cell));
      }
      if (cells.some((c) => c.length > 0)) {
        rows.push(cells);
      }
    }
    if (rows.length > 0) {
      tables.push(rows);
    }
  }
  return tables;
}

function htmlToLines(rawHtml: string): string[] {
  const cleaned = rawHtml
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|tr|li|blockquote|section|article)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' | ');

  return decodeHtmlEntities(cleaned.replace(/<[^>]+>/g, ' '))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val).trim();
  }
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text.trim();
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
    if ('result' in val && val.result !== undefined) {
      return String(val.result).trim();
    }
  }
  return '';
}

function parseCsvToRows(text: string): string[][] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line) => {
    const delimiter =
      line.includes(';') && !line.includes(',')
        ? ';'
        : line.includes('\t')
        ? '\t'
        : ',';
    const cols: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  });
}

async function extractTextAndTablesFromBuffer(
  buffer: Buffer,
  filename: string
): Promise<{
  kind: 'sheet' | 'doc';
  sheets: string[][][];
  tables: string[][][];
  lines: string[];
}> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const isZipMagic =
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04;

  if (ext === 'xlsx' || (ext === 'xls' && isZipMagic)) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheets: string[][][] = [];
    for (const sheet of workbook.worksheets) {
      const rows: string[][] = [];
      sheet.eachRow((row) => {
        const maxCols = Math.max(row.cellCount, sheet.columnCount, 6);
        const vals: string[] = [];
        for (let c = 1; c <= maxCols; c++) {
          vals.push(cellToString(row.getCell(c).value));
        }
        if (vals.some((v) => v.length > 0)) rows.push(vals);
      });
      if (rows.length > 0) sheets.push(rows);
    }
    return { kind: 'sheet', sheets, tables: [], lines: [] };
  }

  if (ext === 'xls') {
    const head = buffer.subarray(0, 512).toString('utf8').toLowerCase();
    if (head.includes('<html') || head.includes('<table')) {
      const html = buffer.toString('utf8');
      return {
        kind: 'doc',
        sheets: [],
        tables: extractHtmlTables(html),
        lines: htmlToLines(html),
      };
    }
    throw new Error(
      'Format .xls lama (Excel 97–2003) belum didukung. Simpan ulang file menjadi .xlsx atau .csv lalu unggah kembali.'
    );
  }

  if (ext === 'csv' || ext === 'txt') {
    const rows = parseCsvToRows(buffer.toString('utf8'));
    return { kind: 'sheet', sheets: [rows], tables: [], lines: [] };
  }

  if (ext === 'docx') {
    const { value: html } = await mammoth.convertToHtml({ buffer });
    const tables = extractHtmlTables(html);
    const lines = htmlToLines(html);
    if (lines.length === 0) {
      const { value: raw } = await mammoth.extractRawText({ buffer });
      return {
        kind: 'doc',
        sheets: [],
        tables,
        lines: raw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
      };
    }
    return { kind: 'doc', sheets: [], tables, lines };
  }

  if (ext === 'doc') {
    if (isZipMagic) {
      const { value: html } = await mammoth.convertToHtml({ buffer });
      return {
        kind: 'doc',
        sheets: [],
        tables: extractHtmlTables(html),
        lines: htmlToLines(html),
      };
    }
    const head = buffer.subarray(0, 512).toString('utf8').toLowerCase();
    if (head.includes('<html') || head.includes('<table') || head.includes('<p')) {
      const html = buffer.toString('utf8');
      return {
        kind: 'doc',
        sheets: [],
        tables: extractHtmlTables(html),
        lines: htmlToLines(html),
      };
    }
    throw new Error(
      'File .doc format lama (Word 97–2003) tidak didukung langsung. Simpan ulang file menjadi .docx (Word Document) atau .xlsx lalu unggah kembali.'
    );
  }

  if (ext === 'pdf') {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join('\n') : result.text;
    const lines = (text || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (lines.length === 0) {
      throw new Error(
        'PDF tidak memiliki teks yang bisa dibaca (kemungkinan PDF hasil scan/gambar). Gunakan file .xlsx atau .docx agar dapat terbaca.'
      );
    }
    return { kind: 'doc', sheets: [], tables: [], lines };
  }

  throw new Error(
    'Format file tidak didukung. Gunakan file .xlsx, .docx, .pdf, atau .csv.'
  );
}

// ==================== STUDENT ROSTER PARSING ====================

function normalizeGender(raw: string): 'L' | 'P' {
  const clean = raw.trim().toUpperCase();
  if (clean === 'P' || clean.startsWith('PEREMPUAN') || clean === 'PR' || clean === 'W' || clean === 'F') {
    return 'P';
  }
  return 'L';
}

function normalizeNisn(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (/^\d{6,15}$/.test(digits)) return digits;
  return '';
}

function looksLikeStudentHeader(row: string[]): boolean {
  const nonEmpty = row.map((c) => c.toLowerCase().trim()).filter(Boolean);
  if (nonEmpty.length < 2) return false;
  const joined = nonEmpty.join(' ');
  return (
    joined.includes('nisn') ||
    joined.includes('nama siswa') ||
    joined.includes('nama lengkap') ||
    (joined.includes('nama') && (joined.includes('kelas') || joined.includes('ruang')))
  );
}

function parseStudentRows(rows: string[][]): ParsedStudentDraft[] {
  if (rows.length === 0) return [];

  let headerIdx = -1;
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    if (looksLikeStudentHeader(rows[i])) {
      headerIdx = i;
      break;
    }
  }

  const colMap: Record<string, number> = {};
  if (headerIdx !== -1) {
    rows[headerIdx].forEach((rawCol, i) => {
      const col = rawCol.toLowerCase().trim();
      if (col.includes('nisn') || col === 'nis') colMap.nisn = i;
      else if (col.includes('nama')) colMap.nama = i;
      else if (col.includes('kelas') || col === 'kls' || col.includes('rombel')) colMap.kelas = i;
      else if (col.includes('ruang') || col.includes('lab') || col.includes('sesi')) colMap.ruang = i;
      else if (
        col === 'jk' ||
        col.includes('(l/p)') ||
        col.includes('l/p') ||
        col.includes('kelamin') ||
        col.includes('gender') ||
        /\bjk\b/.test(col)
      )
        colMap.jk = i;
      else if (col.includes('kode') || col === 'pin' || col.includes('token')) colMap.kode = i;
    });
  }

  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const results: ParsedStudentDraft[] = [];
  const seenNisn = new Set<string>();

  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => c.trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeStudentHeader(row)) continue;

    let nisn = '';
    let nama = '';
    let kelas = 'IX A';
    let ruang = 'Lab Komputer 1';
    let jkRaw = 'L';
    let kodeUnik = '';

    if (colMap.nisn !== undefined || colMap.nama !== undefined) {
      nisn = normalizeNisn(colMap.nisn !== undefined ? row[colMap.nisn] || '' : '');
      nama = (colMap.nama !== undefined ? row[colMap.nama] || '' : '').trim();
      if (colMap.kelas !== undefined && row[colMap.kelas]) kelas = row[colMap.kelas];
      if (colMap.ruang !== undefined && row[colMap.ruang]) ruang = row[colMap.ruang];
      if (colMap.jk !== undefined && row[colMap.jk]) jkRaw = row[colMap.jk];
      if (colMap.kode !== undefined && row[colMap.kode]) kodeUnik = row[colMap.kode];
    } else {
      // Heuristic without header: skip leading sequence number ("1", "2", "1.")
      const cells =
        row.length >= 3 && /^\d{1,3}\.?$/.test(row[0]) ? row.slice(1) : row;
      const nisnIdx = cells.findIndex((c) => /^\d{6,15}$/.test(c.replace(/\D/g, '')) && !/[a-zA-Z]{2,}/.test(c));
      if (nisnIdx !== -1) {
        nisn = normalizeNisn(cells[nisnIdx]);
        const remaining = cells.filter((_, idx) => idx !== nisnIdx);
        nama = remaining[0] || '';
        if (remaining[1]) kelas = remaining[1];
        if (remaining[2]) ruang = remaining[2];
        if (remaining[3]) jkRaw = remaining[3];
        if (remaining[4]) kodeUnik = remaining[4];
      } else {
        nisn = normalizeNisn(cells[0] || '');
        nama = cells[1] || '';
        if (cells[2]) kelas = cells[2];
        if (cells[3]) ruang = cells[3];
        if (cells[4]) jkRaw = cells[4];
        if (cells[5]) kodeUnik = cells[5];
      }
    }

    if (!nisn || !nama || seenNisn.has(nisn)) continue;
    seenNisn.add(nisn);

    const cleanCode = kodeUnik.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);

    results.push({
      nisn,
      nama: nama.slice(0, 80),
      kelas: (kelas.trim() || 'IX A').slice(0, 20),
      ruang: (ruang.trim() || 'Lab Komputer 1').slice(0, 40),
      jenisKelamin: normalizeGender(jkRaw),
      ...(cleanCode.length >= 4 ? { kodeUnik: cleanCode } : {}),
    });
  }

  return results;
}

function parseStudentLines(lines: string[]): ParsedStudentDraft[] {
  const candidateRows: string[][] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length < 6) continue;

    // 1. Delimited lines (|, ;, comma, tab, or " - ")
    if (line.includes('|') || line.includes(';') || line.includes('\t')) {
      const parts = line
        .split(/\s*[|;\t]\s*/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        candidateRows.push(parts);
        continue;
      }
    }

    if (line.includes(',')) {
      const parts = line.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2 && parts.some((p) => /^\d{6,15}$/.test(p.replace(/\D/g, '')))) {
        candidateRows.push(parts);
        continue;
      }
    }

    if (/\s+[-–—]\s+/.test(line)) {
      const parts = line
        .replace(/^\d{1,3}[.)]\s+/, '')
        .split(/\s+[-–—]\s+/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2 && parts.some((p) => /^\d{6,15}$/.test(p.replace(/\D/g, '')))) {
        candidateRows.push(parts);
        continue;
      }
    }

    // 2. Space-separated PDF table lines: e.g. "1 0094812001 Ahmad Fauzan IX A Lab 1 L"
    const nisnMatch = line.match(/\b(\d{6,15})\b/);
    if (!nisnMatch) continue;
    const nisn = nisnMatch[1];

    let rest = line
      .replace(/^\d{1,3}[.)]?\s+/, '')
      .replace(nisn, ' ')
      .replace(/[()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!rest) continue;

    let jk = 'L';
    const jkMatch = rest.match(/\b(L|P|Laki-laki|Perempuan)\b$/i);
    if (jkMatch) {
      jk = jkMatch[1];
      rest = rest.slice(0, jkMatch.index).trim();
    }

    let kelas = 'IX A';
    let ruang = 'Lab Komputer 1';
    const kelasMatch = rest.match(/\b(VII|VIII|IX|7|8|9)\s*[-.]?\s*([A-Z])?\b/i);
    if (kelasMatch && kelasMatch.index !== undefined) {
      const gradeRaw = kelasMatch[1].toUpperCase();
      const grade =
        gradeRaw === '7' ? 'VII' : gradeRaw === '8' ? 'VIII' : gradeRaw === '9' ? 'IX' : gradeRaw;
      const letter = kelasMatch[2] ? kelasMatch[2].toUpperCase() : 'A';
      kelas = `${grade} ${letter}`;
      const afterKelas = rest.slice(kelasMatch.index + kelasMatch[0].length).trim();
      const beforeKelas = rest.slice(0, kelasMatch.index).trim();
      rest = beforeKelas || rest;
      if (afterKelas) {
        ruang = afterKelas.replace(/^[-–|,:\s]+/, '').slice(0, 40) || ruang;
      }
    }

    const nama = rest.replace(/^[-–|,:\s]+|[-–|,:\s]+$/g, '').trim();
    if (nama) {
      candidateRows.push([nisn, nama, kelas, ruang, jk]);
    }
  }

  return parseStudentRows(candidateRows);
}

export async function parseStudentsFromFile(
  buffer: Buffer,
  filename: string
): Promise<ParsedStudentDraft[]> {
  const extracted = await extractTextAndTablesFromBuffer(buffer, filename);

  if (extracted.kind === 'sheet') {
    for (const rows of extracted.sheets) {
      const parsed = parseStudentRows(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }

  const fromTables: ParsedStudentDraft[] = [];
  for (const tbl of extracted.tables) {
    fromTables.push(...parseStudentRows(tbl));
  }
  if (fromTables.length > 0) {
    const dedup = new Map<string, ParsedStudentDraft>();
    for (const s of fromTables) {
      if (!dedup.has(s.nisn)) dedup.set(s.nisn, s);
    }
    return Array.from(dedup.values());
  }

  return parseStudentLines(extracted.lines);
}

// ==================== TEACHER ROSTER PARSING ====================

function looksLikeTeacherHeader(row: string[]): boolean {
  const joined = row.map((c) => c.toLowerCase().trim()).join(' ');
  return (
    joined.includes('nama guru') ||
    joined.includes('nama lengkap') ||
    joined.includes('guru pengampu') ||
    (joined.includes('nama') && (joined.includes('mapel') || joined.includes('mata pelajaran') || joined.includes('no')))
  );
}

function isIgnorableTeacherLine(text: string): boolean {
  const low = text.toLowerCase().trim();
  if (!low || low.length < 2) return true;
  if (/^\d+$/.test(low)) return true;
  if (/^(daftar|data|rekap|jadwal|smp|mts|tahun|semester|kurikulum|no\.?|nama\s*guru|mata\s*pelajaran|mapel)\b/i.test(low) && low.length < 55) {
    return true;
  }
  return false;
}

function parseTeacherRows(rows: string[][]): ParsedTeacherDraft[] {
  if (rows.length === 0) return [];

  let headerIdx = -1;
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    if (looksLikeTeacherHeader(rows[i])) {
      headerIdx = i;
      break;
    }
  }

  const colMap: Record<string, number> = {};
  if (headerIdx !== -1) {
    rows[headerIdx].forEach((rawCol, i) => {
      const col = rawCol.toLowerCase().trim();
      if (col.includes('nama') || col === 'guru') colMap.nama = i;
      else if (col.includes('mapel') || col.includes('pelajaran') || col.includes('bidang') || col.includes('pengampu')) {
        colMap.subject = i;
      }
    });
  }

  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const results: ParsedTeacherDraft[] = [];
  const seenNames = new Set<string>();

  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => c.trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeTeacherHeader(row)) continue;

    let displayName = '';
    let subject = '';

    if (colMap.nama !== undefined) {
      displayName = row[colMap.nama] || '';
      if (colMap.subject !== undefined) subject = row[colMap.subject] || '';
    } else {
      const cells =
        row.length >= 2 && /^\d{1,3}\.?$/.test(row[0]) ? row.slice(1) : row;
      // Skip NIP-only column if present before name
      const nonIdCells = cells.filter((c) => !/^\d{8,20}$/.test(c.replace(/\s+/g, '')));
      displayName = nonIdCells[0] || '';
      subject = nonIdCells[1] || '';
    }

    displayName = displayName.replace(/^\d{1,3}[.)]\s+/, '').trim().slice(0, 80);
    subject = subject.trim().slice(0, 80);

    if (isIgnorableTeacherLine(displayName)) continue;
    const key = displayName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    results.push({ displayName, subject });
  }

  return results;
}

function parseTeacherLines(lines: string[]): ParsedTeacherDraft[] {
  const results: ParsedTeacherDraft[] = [];
  const seenNames = new Set<string>();

  for (const rawLine of lines) {
    const cleaned = rawLine.replace(/^\d{1,3}[.)]\s+/, '').trim();
    if (isIgnorableTeacherLine(cleaned)) continue;

    let displayName = cleaned;
    let subject = '';

    if (cleaned.includes('|') || cleaned.includes(';') || cleaned.includes('\t')) {
      const parts = cleaned
        .split(/\s*[|;\t]\s*/)
        .map((p) => p.trim())
        .filter((p) => p && !/^\d{1,3}\.?$/.test(p) && !/^\d{8,20}$/.test(p.replace(/\s+/g, '')));
      displayName = parts[0] || '';
      subject = parts[1] || '';
    } else if (/\s+[-–—]\s+/.test(cleaned)) {
      const parts = cleaned.split(/\s+[-–—]\s+/);
      displayName = parts[0]?.trim() || '';
      subject = parts.slice(1).join(' - ').trim();
    } else if (/^(.+?)\s*\(([^)]+)\)\s*$/.test(cleaned)) {
      const m = cleaned.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      if (m) {
        displayName = m[1].trim();
        subject = m[2].trim();
      }
    }

    displayName = displayName.slice(0, 80);
    subject = subject.slice(0, 80);
    if (isIgnorableTeacherLine(displayName)) continue;

    const key = displayName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    results.push({ displayName, subject });
  }

  return results;
}

export async function parseTeachersFromFile(
  buffer: Buffer,
  filename: string
): Promise<ParsedTeacherDraft[]> {
  const extracted = await extractTextAndTablesFromBuffer(buffer, filename);

  if (extracted.kind === 'sheet') {
    for (const rows of extracted.sheets) {
      const parsed = parseTeacherRows(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }

  const fromTables: ParsedTeacherDraft[] = [];
  for (const tbl of extracted.tables) {
    fromTables.push(...parseTeacherRows(tbl));
  }
  if (fromTables.length > 0) {
    const dedup = new Map<string, ParsedTeacherDraft>();
    for (const t of fromTables) {
      const key = t.displayName.toLowerCase();
      if (!dedup.has(key)) dedup.set(key, t);
    }
    return Array.from(dedup.values());
  }

  return parseTeacherLines(extracted.lines);
}

// ==================== EXCEL TEMPLATES ====================

export async function buildExcelStudentTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Template Data Siswa');

  sheet.columns = [
    { header: 'NISN', key: 'nisn', width: 16 },
    { header: 'Nama Lengkap', key: 'nama', width: 32 },
    { header: 'Kelas', key: 'kelas', width: 12 },
    { header: 'Ruang', key: 'ruang', width: 20 },
    { header: 'JK (L/P)', key: 'jk', width: 10 },
    { header: 'Kode Unik (Opsional)', key: 'kode', width: 22 },
  ];

  sheet.addRow({
    nisn: '0094812091',
    nama: 'Dina Kartika Sari',
    kelas: 'IX A',
    ruang: 'Lab Komputer 1',
    jk: 'P',
    kode: '',
  });
  sheet.addRow({
    nisn: '0094812092',
    nama: 'Galih Prakoso',
    kelas: 'IX B',
    ruang: 'Lab Komputer 2',
    jk: 'L',
    kode: '',
  });

  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

export async function buildExcelTeacherTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Template Data Guru');

  sheet.columns = [
    { header: 'Nama Guru', key: 'nama', width: 34 },
    { header: 'Mata Pelajaran', key: 'mapel', width: 28 },
  ];

  sheet.addRow({
    nama: 'Budi Santoso, S.Pd',
    mapel: 'Matematika',
  });
  sheet.addRow({
    nama: 'Siti Aminah, S.Pd',
    mapel: 'Bahasa Indonesia',
  });

  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}
