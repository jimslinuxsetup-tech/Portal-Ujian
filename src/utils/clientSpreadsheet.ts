import type {
  ParsedQuestionDraft,
  ParsedStudentDraft,
  ParsedTeacherDraft,
  QuestionType,
} from '../types';

// ==================== CRC32 + STORE ZIP BUILDER (FOR XLSX TEMPLATES) ====================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatUint8(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function buildZipStore(entries: Array<{ name: string; content: string | Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const dataBytes =
      typeof entry.content === 'string' ? enc.encode(entry.content) : entry.content;
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression method 0 = STORE
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5421, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return concatUint8([...localParts, ...centralParts, eocd]);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetters(idx: number): string {
  let n = idx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function colLettersToIndex(letters: string): number {
  let col = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col - 1;
}

type CellInput = string | number;

function buildXlsxBytes(
  sheetName: string,
  colWidths: number[],
  rows: CellInput[][]
): Uint8Array {
  const safeSheetName = escapeXml(sheetName.slice(0, 31));
  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('');

  const rowsXml = rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const isHeader = rIdx === 0;
      const cellsXml = row
        .map((val, cIdx) => {
          const ref = `${colIndexToLetters(cIdx)}${rowNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}" s="${isHeader ? 1 : 0}"><v>${val}</v></c>`;
          }
          const str = String(val ?? '');
          return `<c r="${ref}" s="${isHeader ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(str)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0B1320"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEBF3FF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;

  return buildZipStore([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml },
  ]);
}

export function buildQuestionTemplateXlsxBytes(): Uint8Array {
  return buildXlsxBytes(
    'Template Soal Ujian',
    [12, 48, 22, 22, 22, 22, 28, 10, 32],
    [
      [
        'Jenis',
        'Pertanyaan',
        'Opsi A',
        'Opsi B',
        'Opsi C',
        'Opsi D',
        'Kunci / Rubrik',
        'Bobot',
        'Gambar (URL Opsional)',
      ],
      [
        'PG',
        'Hasil dari 2x + 5 = 15. Nilai x yang memenuhi adalah ....',
        '3',
        '5',
        '7',
        '10',
        'B',
        10,
        '',
      ],
      [
        'ESAI',
        'Jelaskan secara singkat 3 faktor yang memengaruhi laju fotosintesis pada tumbuhan!',
        '',
        '',
        '',
        '',
        'Intensitas cahaya, konsentrasi CO2, suhu, dan ketersediaan air.',
        20,
        '',
      ],
    ]
  );
}

export function buildStudentTemplateXlsxBytes(): Uint8Array {
  return buildXlsxBytes(
    'Template Siswa Per Rombel',
    [16, 36, 12],
    [
      ['NISN', 'Nama Lengkap', 'JK (L/P)'],
      ['0094812091', 'Dina Kartika Sari', 'P'],
      ['0094812092', 'Galih Prakoso', 'L'],
      ['0094812093', 'Siti Nurhaliza', 'P'],
    ]
  );
}

export function buildTeacherTemplateXlsxBytes(): Uint8Array {
  return buildXlsxBytes(
    'Template Data Guru',
    [34, 28],
    [
      ['Nama Guru', 'Mata Pelajaran'],
      ['Budi Santoso, S.Pd', 'Matematika'],
      ['Siti Aminah, S.Pd', 'Bahasa Indonesia'],
    ]
  );
}

export function triggerBytesDownload(
  bytes: Uint8Array,
  filename: string,
  mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  // Keep blob URL alive long enough for iframe / browser download managers
  window.setTimeout(() => {
    try {
      link.remove();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(url);
  }, 60_000);
}

// ==================== ZIP READER (BROWSER DECOMPRESSION STREAM) ====================

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser tidak mendukung ekstraksi ZIP secara lokal.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([copy.buffer]).stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function readZipEntries(buffer: ArrayBuffer): Promise<Map<string, ZipEntry>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const dec = new TextDecoder('utf-8');

  // Locate End of Central Directory (0x06054b50) searching backwards
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('File arsip (.xlsx/.docx) tidak valid atau rusak.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const map = new Map<string, ZipEntry>();
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries && ptr + 46 <= bytes.length; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;

    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || localHeaderOffset + 30 > bytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);

    let data: Uint8Array;
    if (method === 0) {
      data = slice;
    } else if (method === 8) {
      data = await inflateRaw(slice);
    } else {
      continue;
    }
    map.set(name, { name, data });
  }

  return map;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

// ==================== SHARED SPREADSHEET & TEXT PARSERS ====================

function normalizeOptionKey(raw: string): number {
  const clean = raw.trim().toUpperCase();
  if (/^(?:A|1)\b/.test(clean) || clean.startsWith('A')) return 0;
  if (/^(?:B|2)\b/.test(clean) || clean.startsWith('B')) return 1;
  if (/^(?:C|3)\b/.test(clean) || clean.startsWith('C')) return 2;
  if (/^(?:D|4)\b/.test(clean) || clean.startsWith('D')) return 3;
  return 0;
}

function isUsableImageSrc(src: string): boolean {
  const trimmed = src.replace(/\s+/g, '').trim();
  if (!trimmed) return false;
  if (/^https:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function splitInlineExamTokens(line: string): string[] {
  // Split inline "Kunci: B" or "Jawaban: C" at the end of a line
  let work = line.replace(
    /\s+((?:kunci(?:\s+jawaban)?|jawaban|rubrik)\s*[:=-]\s*.+)$/i,
    '\n$1'
  );
  // Count option markers in the line; split when 2+ markers or question + option marker appear together
  const markerMatches = work.match(/(?:^|\s)\(?[A-Da-d][.)]\s+\S/g);
  if (markerMatches && markerMatches.length >= 2) {
    work = work.replace(/\s+(?=\(?[A-Da-d][.)]\s+\S)/g, '\n');
  } else {
    // Also handle "1. Pertanyaan? A. Pilihan" on one line
    const qPlusOpt = work.match(/^(?:soal\s*(?:no\.?|nomor)?\s*)?\d{1,3}\s*[.)]\s*.+\s+\(?[A-Da-d][.)]\s+\S/i);
    if (qPlusOpt) {
      work = work.replace(/\s+(?=\(?[A-Da-d][.)]\s+\S)/g, '\n');
    }
  }
  return work
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

const IMG_TOKEN_START = '__IMG_TOKEN__';
const IMG_TOKEN_END = '__END_IMG__';

export function parseLinesToQuestionsClient(rawText: string): ParsedQuestionDraft[] {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ');

  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const expandedLines: string[] = [];
  for (const raw of rawLines) {
    if (raw.includes(IMG_TOKEN_START)) {
      expandedLines.push(raw);
    } else {
      expandedLines.push(...splitInlineExamTokens(raw));
    }
  }

  const results: ParsedQuestionDraft[] = [];

  type WorkingBlock = {
    promptLines: string[];
    options: [string, string, string, string];
    hasAnyOption: boolean;
    activeOptionIdx: number | null;
    answerRaw: string;
    explicitType: QuestionType | null;
    points: number | null;
    imageUrl?: string;
  };

  let current: WorkingBlock | null = null;

  const flushCurrent = () => {
    if (!current) return;
    let rawPrompt = current.promptLines.join(' ').trim();
    if (!rawPrompt && current.imageUrl) {
      rawPrompt = 'Perhatikan gambar berikut!';
    }
    if (!rawPrompt) {
      current = null;
      return;
    }

    const isEssay =
      current.explicitType === 'ESAI' ||
      (!current.hasAnyOption && current.explicitType !== 'PG');

    if (isEssay) {
      results.push({
        type: 'ESAI',
        prompt: rawPrompt,
        options: ['', '', '', ''],
        correctIndex: 0,
        essayRubric: current.answerRaw.trim(),
        points: current.points ?? 20,
        ...(current.imageUrl ? { imageUrl: current.imageUrl } : {}),
      });
    } else {
      const filledOptions = current.options.map((opt, idx) =>
        opt.trim() ? opt.trim() : `Pilihan ${['A', 'B', 'C', 'D'][idx]}`
      );
      results.push({
        type: 'PG',
        prompt: rawPrompt,
        options: filledOptions,
        correctIndex: normalizeOptionKey(current.answerRaw || 'A'),
        essayRubric: '',
        points: current.points ?? 10,
        ...(current.imageUrl ? { imageUrl: current.imageUrl } : {}),
      });
    }
    current = null;
  };

  const questionStartRe =
    /^(?:soal\s*(?:no\.?|nomor)?\s*|\(?\s*)?(\d{1,3})\s*[.)]\s*(.+)$/i;
  const questionStartNumOnlyRe =
    /^(?:soal\s*(?:no\.?|nomor)?\s*|\(?\s*)?(\d{1,3})\s*[.)]\s*$/i;
  const optionRe = /^\(?([A-Da-d])\s*[.):]\s*(.+)$/;
  const answerRe = /^(?:kunci(?:\s+jawaban)?|jawaban(?:\s+benar)?|rubrik)\s*[:=-]\s*(.+)$/i;
  const pointsRe = /^(?:bobot|poin|skor)\s*[:=-]\s*(\d+)/i;
  const imgTokenRe = /__IMG_TOKEN__(.+?)__END_IMG__/g;

  for (const rawLine of expandedLines) {
    const lineImages: string[] = [];
    const line = rawLine
      .replace(imgTokenRe, (_m, src: string) => {
        if (isUsableImageSrc(src)) {
          lineImages.push(src.replace(/\s+/g, ''));
        }
        return ' ';
      })
      .replace(/\s+/g, ' ')
      .trim();

    if (!line && lineImages.length > 0) {
      if (current && !current.imageUrl) {
        current.imageUrl = lineImages[0];
      }
      continue;
    }

    if (!line) continue;

    // Avoid mistaking numeric dates/years like "2024." inside prompt unless it's a reasonable question number
    const qMatch = line.match(questionStartRe);
    const qNum = qMatch ? Number(qMatch[1]) : 0;
    const qNumOnlyMatch = !qMatch ? line.match(questionStartNumOnlyRe) : null;
    const isLikelyQuestionStart =
      (qMatch && qNum >= 1 && qNum <= 250 && qMatch[2].trim().length > 0) ||
      Boolean(qNumOnlyMatch);

    if (isLikelyQuestionStart) {
      flushCurrent();
      let promptText = qMatch ? qMatch[2].trim() : '';
      let explicitType: QuestionType | null = null;

      if (promptText) {
        if (/^\[?\s*(?:esai|essay|uraian)\s*\]?/i.test(promptText)) {
          explicitType = 'ESAI';
          promptText = promptText
            .replace(/^\[?\s*(?:esai|essay|uraian)\s*\]?\s*[:-]?\s*/i, '')
            .trim();
        } else if (/^\[?\s*(?:pg|pilihan\s*ganda)\s*\]?/i.test(promptText)) {
          explicitType = 'PG';
          promptText = promptText
            .replace(/^\[?\s*(?:pg|pilihan\s*ganda)\s*\]?\s*[:-]?\s*/i, '')
            .trim();
        }
      }

      current = {
        promptLines: promptText ? [promptText] : [],
        options: ['', '', '', ''],
        hasAnyOption: false,
        activeOptionIdx: null,
        answerRaw: '',
        explicitType,
        points: null,
        ...(lineImages.length > 0 ? { imageUrl: lineImages[0] } : {}),
      };
      continue;
    }

    if (!current) continue;

    if (lineImages.length > 0 && !current.imageUrl) {
      current.imageUrl = lineImages[0];
    }

    const ansMatch = line.match(answerRe);
    if (ansMatch) {
      current.answerRaw = ansMatch[1].trim();
      current.activeOptionIdx = null;
      continue;
    }

    const ptsMatch = line.match(pointsRe);
    if (ptsMatch) {
      current.points = Math.min(100, Math.max(1, Number(ptsMatch[1]) || 10));
      current.activeOptionIdx = null;
      continue;
    }

    const optMatch = line.match(optionRe);
    if (optMatch) {
      const idx = ['A', 'B', 'C', 'D'].indexOf(optMatch[1].toUpperCase());
      if (idx !== -1 && optMatch[2].trim().length > 0) {
        current.hasAnyOption = true;
        current.activeOptionIdx = idx;
        current.options[idx] = optMatch[2].trim();
        continue;
      }
    }

    if (current.activeOptionIdx !== null) {
      current.options[current.activeOptionIdx] =
        `${current.options[current.activeOptionIdx]} ${line}`.trim();
    } else {
      current.promptLines.push(line);
    }
  }

  flushCurrent();
  return results;
}

function looksLikeQuestionHeader(row: string[]): boolean {
  const nonEmpty = row.map((c) => c.toLowerCase().trim()).filter(Boolean);
  if (nonEmpty.length < 2) return false;
  const hasPromptCol = nonEmpty.some(
    (c) => c.includes('pertanyaan') || c.includes('soal') || c.includes('question')
  );
  const hasMetaCol = nonEmpty.some(
    (c) =>
      c.includes('opsi') ||
      c.includes('pilihan') ||
      c.includes('jawaban') ||
      c.includes('kunci') ||
      c.includes('rubrik') ||
      c.includes('jenis') ||
      c.includes('tipe') ||
      c.includes('bobot') ||
      c.includes('poin') ||
      c === 'a' ||
      c === 'b'
  );
  const joined = nonEmpty.join(' ');
  return (hasPromptCol && hasMetaCol) || (joined.includes('opsi a') && joined.includes('opsi b'));
}

export function parseQuestionSpreadsheetRowsClient(rows: string[][]): ParsedQuestionDraft[] {
  if (rows.length === 0) return [];

  let headerIdx = -1;
  for (let i = 0; i < Math.min(8, rows.length); i++) {
    if (looksLikeQuestionHeader(rows[i])) {
      headerIdx = i;
      break;
    }
  }

  const headerMap: Record<string, number> = {};
  if (headerIdx !== -1) {
    rows[headerIdx].forEach((rawCol, i) => {
      const col = rawCol.toLowerCase().trim();
      if (!col) return;
      if (col === 'no' || col === 'nomor' || col === 'no.') headerMap.no = i;
      else if (col.includes('jenis') || col.includes('tipe') || col === 'type') headerMap.type = i;
      else if (col.includes('pertanyaan') || col.includes('soal') || col.includes('question'))
        headerMap.prompt = i;
      else if (col === 'a' || col.includes('opsi a') || col.includes('pilihan a') || col.includes('jawaban a'))
        headerMap.optA = i;
      else if (col === 'b' || col.includes('opsi b') || col.includes('pilihan b') || col.includes('jawaban b'))
        headerMap.optB = i;
      else if (col === 'c' || col.includes('opsi c') || col.includes('pilihan c') || col.includes('jawaban c'))
        headerMap.optC = i;
      else if (col === 'd' || col.includes('opsi d') || col.includes('pilihan d') || col.includes('jawaban d'))
        headerMap.optD = i;
      else if (
        col.includes('kunci') ||
        col.includes('jawaban') ||
        col.includes('answer') ||
        col.includes('rubrik')
      )
        headerMap.answer = i;
      else if (col.includes('bobot') || col.includes('poin') || col.includes('skor'))
        headerMap.points = i;
      else if (col.includes('gambar') || col.includes('image') || col.includes('foto'))
        headerMap.image = i;
    });
  }

  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const parsed: ParsedQuestionDraft[] = [];

  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => (c ?? '').trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeQuestionHeader(row)) continue;

    // If no header row and first column is purely a sequence number ("1", "2."), shift view
    const effectiveRow =
      headerIdx === -1 && row.length >= 3 && /^\d{1,3}\.?$/.test(row[0])
        ? row.slice(1)
        : row;

    const rawType =
      headerMap.type !== undefined
        ? row[headerMap.type] || ''
        : headerIdx === -1
        ? effectiveRow[0] || ''
        : '';
    const prompt =
      headerMap.prompt !== undefined
        ? row[headerMap.prompt] || ''
        : effectiveRow[1] || '';
    const optA =
      headerMap.optA !== undefined
        ? row[headerMap.optA] || ''
        : effectiveRow[2] || '';
    const optB =
      headerMap.optB !== undefined
        ? row[headerMap.optB] || ''
        : effectiveRow[3] || '';
    const optC =
      headerMap.optC !== undefined
        ? row[headerMap.optC] || ''
        : effectiveRow[4] || '';
    const optD =
      headerMap.optD !== undefined
        ? row[headerMap.optD] || ''
        : effectiveRow[5] || '';
    const answer =
      headerMap.answer !== undefined
        ? row[headerMap.answer] || ''
        : effectiveRow[6] || '';
    const rawPts =
      headerMap.points !== undefined
        ? row[headerMap.points] || ''
        : effectiveRow[7] || '';
    const rawImage =
      headerMap.image !== undefined
        ? row[headerMap.image] || ''
        : effectiveRow[8] || '';

    const finalPrompt =
      headerMap.prompt !== undefined
        ? prompt
        : rawType.length > 15 && !/^(pg|pilihan|esai|essay|uraian)/i.test(rawType)
        ? rawType
        : prompt;

    if (!finalPrompt.trim()) continue;

    const cleanTypeUpper = rawType.trim().toUpperCase();
    const hasOptions = Boolean(optA.trim() || optB.trim() || optC.trim() || optD.trim());
    const isEssay =
      cleanTypeUpper.includes('ESAI') ||
      cleanTypeUpper.includes('ESSAY') ||
      cleanTypeUpper.includes('URAIAN') ||
      (!hasOptions && !cleanTypeUpper.includes('PG'));

    const numericPts = Number(rawPts);
    const points =
      Number.isFinite(numericPts) && numericPts >= 1 && numericPts <= 100
        ? Math.round(numericPts)
        : isEssay
        ? 20
        : 10;

    const imageUrl = isUsableImageSrc(rawImage) ? rawImage.replace(/\s+/g, '').trim() : undefined;

    if (isEssay) {
      parsed.push({
        type: 'ESAI',
        prompt: finalPrompt.trim(),
        options: ['', '', '', ''],
        correctIndex: 0,
        essayRubric: answer.trim(),
        points,
        ...(imageUrl ? { imageUrl } : {}),
      });
    } else {
      parsed.push({
        type: 'PG',
        prompt: finalPrompt.trim(),
        options: [
          optA.trim() || 'Pilihan A',
          optB.trim() || 'Pilihan B',
          optC.trim() || 'Pilihan C',
          optD.trim() || 'Pilihan D',
        ],
        correctIndex: normalizeOptionKey(answer || 'A'),
        essayRubric: '',
        points,
        ...(imageUrl ? { imageUrl } : {}),
      });
    }
  }

  return parsed;
}

// ==================== XLSX XML READER ====================

function parseXmlDoc(xmlBytes: Uint8Array): Document {
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  return new DOMParser().parseFromString(xmlText, 'application/xml');
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const all = root.getElementsByTagName('*');
  const out: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.localName === localName) out.push(el);
  }
  return out;
}

async function readXlsxAllSheetsRows(buffer: ArrayBuffer): Promise<string[][][]> {
  const entries = await readZipEntries(buffer);

  // Read shared strings if present
  const sharedStrings: string[] = [];
  const ssEntry = entries.get('xl/sharedStrings.xml');
  if (ssEntry) {
    const ssDoc = parseXmlDoc(ssEntry.data);
    const siList = getElementsByLocalName(ssDoc, 'si');
    for (const si of siList) {
      const tNodes = getElementsByLocalName(si, 't');
      sharedStrings.push(tNodes.map((n) => n.textContent || '').join('').trim());
    }
  }

  // Gather worksheet paths in order
  const sheetPaths: string[] = [];
  const wbEntry = entries.get('xl/workbook.xml');
  const wbRelsEntry = entries.get('xl/_rels/workbook.xml.rels');
  if (wbEntry && wbRelsEntry) {
    const relsDoc = parseXmlDoc(wbRelsEntry.data);
    const relMap = new Map<string, string>();
    for (const rel of getElementsByLocalName(relsDoc, 'Relationship')) {
      const id = rel.getAttribute('Id') || '';
      const target = rel.getAttribute('Target') || '';
      if (id && target) {
        const normalized = target.startsWith('/')
          ? target.slice(1)
          : target.startsWith('xl/')
          ? target
          : `xl/${target}`;
        relMap.set(id, normalized);
      }
    }
    const wbDoc = parseXmlDoc(wbEntry.data);
    for (const sh of getElementsByLocalName(wbDoc, 'sheet')) {
      const rId =
        sh.getAttribute('r:id') ||
        sh.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'id'
        ) ||
        '';
      const path = relMap.get(rId);
      if (path && entries.has(path)) sheetPaths.push(path);
    }
  }

  if (sheetPaths.length === 0) {
    for (const name of Array.from(entries.keys()).sort()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
        sheetPaths.push(name);
      }
    }
  }

  const allSheets: string[][][] = [];
  for (const path of sheetPaths) {
    const entry = entries.get(path);
    if (!entry) continue;
    const doc = parseXmlDoc(entry.data);
    const rowNodes = getElementsByLocalName(doc, 'row');
    const sheetRows: string[][] = [];

    for (const rowNode of rowNodes) {
      const cells = getElementsByLocalName(rowNode, 'c');
      const rowArr: string[] = [];
      let fallbackIdx = 0;

      for (const c of cells) {
        const ref = c.getAttribute('r') || '';
        const refMatch = ref.match(/^([A-Z]+)\d+$/i);
        const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : fallbackIdx;
        fallbackIdx = colIdx + 1;

        while (rowArr.length <= colIdx) rowArr.push('');

        const type = c.getAttribute('t') || '';
        let val = '';
        if (type === 'inlineStr') {
          val = getElementsByLocalName(c, 't')
            .map((t) => t.textContent || '')
            .join('');
        } else if (type === 's') {
          const vNode = getElementsByLocalName(c, 'v')[0];
          const idx = Number(vNode?.textContent ?? '');
          val = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
        } else {
          const vNode = getElementsByLocalName(c, 'v')[0];
          val = vNode?.textContent || '';
        }
        rowArr[colIdx] = val.trim();
      }

      if (rowArr.some((v) => v.length > 0)) {
        sheetRows.push(rowArr);
      }
    }

    if (sheetRows.length > 0) allSheets.push(sheetRows);
  }

  return allSheets;
}

// ==================== DOCX XML READER (TEXT + LISTS + TABLES + IMAGES) ====================

async function extractDocxClient(buffer: ArrayBuffer): Promise<{
  tables: string[][][];
  textWithImages: string;
}> {
  const entries = await readZipEntries(buffer);
  const docEntry = entries.get('word/document.xml');
  if (!docEntry) {
    throw new Error('Isi dokumen Word (.docx) tidak ditemukan.');
  }

  // Map relationship IDs -> embedded image data URLs
  const imageMap = new Map<string, string>();
  const relsEntry = entries.get('word/_rels/document.xml.rels');
  if (relsEntry) {
    const relsDoc = parseXmlDoc(relsEntry.data);
    for (const rel of getElementsByLocalName(relsDoc, 'Relationship')) {
      const id = rel.getAttribute('Id') || '';
      const target = rel.getAttribute('Target') || '';
      if (!id || !target) continue;
      const cleanPath = target.startsWith('/')
        ? target.slice(1)
        : target.startsWith('word/')
        ? target
        : `word/${target.replace(/^\.\//, '')}`;
      const mediaEntry = entries.get(cleanPath);
      if (!mediaEntry) continue;
      const ext = cleanPath.split('.').pop()?.toLowerCase() ?? '';
      const mimeMap: Record<string, string> = {
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        gif: 'image/gif',
        webp: 'image/webp',
        bmp: 'image/bmp',
      };
      const mime = mimeMap[ext];
      if (!mime) continue;
      const b64 = uint8ToBase64(mediaEntry.data);
      imageMap.set(id, `data:${mime};base64,${b64}`);
    }
  }

  // Parse numbering definitions (numId -> abstractNumId -> lvl -> numFmt)
  const numFormatByNumId = new Map<string, Map<string, string>>();
  const numberingEntry = entries.get('word/numbering.xml');
  if (numberingEntry) {
    const numDoc = parseXmlDoc(numberingEntry.data);
    const abstractMap = new Map<string, Map<string, string>>();
    for (const abs of getElementsByLocalName(numDoc, 'abstractNum')) {
      const absId = abs.getAttribute('w:abstractNumId') || abs.getAttribute('abstractNumId') || '';
      if (!absId) continue;
      const lvlMap = new Map<string, string>();
      for (const lvl of getElementsByLocalName(abs, 'lvl')) {
        const ilvl = lvl.getAttribute('w:ilvl') || lvl.getAttribute('ilvl') || '0';
        const fmtEl = getElementsByLocalName(lvl, 'numFmt')[0];
        const fmt = fmtEl?.getAttribute('w:val') || fmtEl?.getAttribute('val') || 'decimal';
        lvlMap.set(ilvl, fmt);
      }
      abstractMap.set(absId, lvlMap);
    }
    for (const num of getElementsByLocalName(numDoc, 'num')) {
      const numId = num.getAttribute('w:numId') || num.getAttribute('numId') || '';
      const absRefEl = getElementsByLocalName(num, 'abstractNumId')[0];
      const absId = absRefEl?.getAttribute('w:val') || absRefEl?.getAttribute('val') || '';
      const lvls = abstractMap.get(absId);
      if (numId && lvls) numFormatByNumId.set(numId, lvls);
    }
  }

  const doc = parseXmlDoc(docEntry.data);
  const body = getElementsByLocalName(doc, 'body')[0];
  if (!body) return { tables: [], textWithImages: '' };

  const listCounters = new Map<string, number>();

  const extractParagraphText = (p: Element): { text: string; images: string[] } => {
    let prefix = '';
    const numPr = getElementsByLocalName(p, 'numPr')[0];
    if (numPr) {
      const ilvlEl = getElementsByLocalName(numPr, 'ilvl')[0];
      const numIdEl = getElementsByLocalName(numPr, 'numId')[0];
      const ilvl = ilvlEl?.getAttribute('w:val') || ilvlEl?.getAttribute('val') || '0';
      const numId = numIdEl?.getAttribute('w:val') || numIdEl?.getAttribute('val') || '0';
      const fmt = numFormatByNumId.get(numId)?.get(ilvl) || (ilvl === '0' ? 'decimal' : 'upperLetter');

      if (fmt !== 'bullet' && fmt !== 'none') {
        const key = `${numId}:${ilvl}`;
        const nextCount = (listCounters.get(key) ?? 0) + 1;
        listCounters.set(key, nextCount);
        // Reset deeper levels
        if (ilvl === '0') {
          listCounters.delete(`${numId}:1`);
          listCounters.delete(`${numId}:2`);
        }
        if (fmt === 'upperLetter' || fmt === 'lowerLetter' || Number(ilvl) >= 1) {
          const letter = String.fromCharCode(64 + Math.min(26, nextCount));
          prefix = `${letter}. `;
        } else {
          prefix = `${nextCount}. `;
        }
      }
    }

    const images: string[] = [];
    for (const blip of getElementsByLocalName(p, 'blip')) {
      const rId =
        blip.getAttribute('r:embed') ||
        blip.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'embed'
        ) ||
        '';
      const src = imageMap.get(rId);
      if (src) images.push(src);
    }
    for (const imgData of getElementsByLocalName(p, 'imagedata')) {
      const rId =
        imgData.getAttribute('r:id') ||
        imgData.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'id'
        ) ||
        '';
      const src = imageMap.get(rId);
      if (src) images.push(src);
    }

    let rawText = '';
    const runs = p.getElementsByTagName('*');
    for (let i = 0; i < runs.length; i++) {
      const el = runs[i];
      if (el.localName === 't' || el.localName === 'delText') {
        rawText += el.textContent || '';
      } else if (el.localName === 'tab') {
        rawText += ' ';
      } else if (el.localName === 'br' || el.localName === 'cr') {
        rawText += '\n';
      }
    }

    rawText = rawText.trim();
    const alreadyHasPrefix =
      /^(?:soal\s*(?:no\.?|nomor)?\s*)?\d{1,3}\s*[.)]/i.test(rawText) ||
      /^\(?[A-Da-d]\s*[.):]/.test(rawText);
    const fullText = prefix && !alreadyHasPrefix ? `${prefix}${rawText}` : rawText;

    return { text: fullText.trim(), images };
  };

  const tables: string[][][] = [];
  const lineChunks: string[] = [];

  for (let i = 0; i < body.children.length; i++) {
    const child = body.children[i];
    if (child.localName === 'p') {
      const { text, images } = extractParagraphText(child);
      if (text) lineChunks.push(text);
      for (const img of images) {
        lineChunks.push(`${IMG_TOKEN_START}${img}${IMG_TOKEN_END}`);
      }
    } else if (child.localName === 'tbl') {
      const tblRows: string[][] = [];
      for (const tr of getElementsByLocalName(child, 'tr')) {
        const rowCells: string[] = [];
        for (const tc of getElementsByLocalName(tr, 'tc')) {
          const cellLines: string[] = [];
          for (const p of getElementsByLocalName(tc, 'p')) {
            const { text, images } = extractParagraphText(p);
            if (text) cellLines.push(text);
            for (const img of images) {
              lineChunks.push(`${IMG_TOKEN_START}${img}${IMG_TOKEN_END}`);
            }
          }
          rowCells.push(cellLines.join('\n').trim());
        }
        if (rowCells.some((c) => c.length > 0)) {
          tblRows.push(rowCells);
          lineChunks.push(rowCells.join(' | '));
        }
      }
      if (tblRows.length > 0) {
        tables.push(tblRows);
      }
    }
  }

  return {
    tables,
    textWithImages: lineChunks.join('\n'),
  };
}

// ==================== CSV & HTML FALLBACK READERS ====================

function parseCsvRowsClient(text: string): string[][] {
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

function extractHtmlTablesClient(html: string): string[][][] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables: string[][][] = [];
  doc.querySelectorAll('table').forEach((tbl) => {
    const rows: string[][] = [];
    tbl.querySelectorAll('tr').forEach((tr) => {
      const cells: string[] = [];
      tr.querySelectorAll('th, td').forEach((cell) => {
        cells.push((cell.textContent || '').replace(/\s+/g, ' ').trim());
      });
      if (cells.some(Boolean)) rows.push(cells);
    });
    if (rows.length > 0) tables.push(rows);
  });
  return tables;
}

function htmlToLinesClient(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const text = doc.body?.innerText || doc.body?.textContent || '';
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// ==================== STUDENT & TEACHER CLIENT PARSERS ====================

function normalizeGender(raw: string): 'L' | 'P' {
  const clean = raw.trim().toUpperCase();
  if (
    clean === 'P' ||
    clean.startsWith('PEREMPUAN') ||
    clean === 'PR' ||
    clean === 'W' ||
    clean === 'F'
  ) {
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

function isGenderToken(val: string): boolean {
  const c = val.trim().toUpperCase();
  return (
    c === 'L' ||
    c === 'P' ||
    c === 'LK' ||
    c === 'PR' ||
    c === 'W' ||
    c === 'F' ||
    c.startsWith('LAKI') ||
    c.startsWith('PEREMPUAN')
  );
}

export function parseStudentRowsClient(rows: string[][]): ParsedStudentDraft[] {
  if (rows.length === 0) return [];

  let headerIdx = -1;
  for (let i = 0; i < Math.min(8, rows.length); i++) {
    if (looksLikeStudentHeader(rows[i])) {
      headerIdx = i;
      break;
    }
  }

  const colMap: Record<string, number> = {};
  if (headerIdx !== -1) {
    rows[headerIdx].forEach((rawCol, i) => {
      const col = rawCol.toLowerCase().trim();
      if (!col) return;
      if (col.includes('nisn') || col === 'nis') colMap.nisn = i;
      else if (col.includes('nama')) colMap.nama = i;
      else if (col.includes('kelas') || col === 'kls' || col === 'rombel') colMap.kelas = i;
      else if (col.includes('ruang') || col.includes('lab') || col.includes('sesi'))
        colMap.ruang = i;
      else if (
        col === 'jk' ||
        col.includes('(l/p)') ||
        col.includes('l/p') ||
        col.includes('kelamin') ||
        col.includes('gender') ||
        /\bjk\b/.test(col)
      ) {
        colMap.jk = i;
      } else if (col.includes('kode') || col === 'pin' || col === 'token') colMap.kode = i;
    });
  }

  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const results: ParsedStudentDraft[] = [];
  const seenNisn = new Set<string>();

  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => (c ?? '').trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeStudentHeader(row)) continue;

    let nisn = '';
    let nama = '';
    let kelas = '';
    let ruang = 'Belum Diatur';
    let jkRaw = 'L';
    let kodeUnik = '';

    if (colMap.nisn !== undefined || colMap.nama !== undefined) {
      nisn = normalizeNisn(colMap.nisn !== undefined ? row[colMap.nisn] || '' : '');
      nama = (colMap.nama !== undefined ? row[colMap.nama] || '' : '').trim();
      if (colMap.kelas !== undefined && row[colMap.kelas]?.trim())
        kelas = row[colMap.kelas].trim();
      if (colMap.ruang !== undefined && row[colMap.ruang]?.trim())
        ruang = row[colMap.ruang].trim();
      if (colMap.jk !== undefined && row[colMap.jk]?.trim())
        jkRaw = row[colMap.jk].trim();
      if (colMap.kode !== undefined && row[colMap.kode]?.trim())
        kodeUnik = row[colMap.kode].trim();
    } else {
      const cells =
        row.length >= 3 && /^\d{1,3}\.?$/.test(row[0]) ? row.slice(1) : row;
      const nisnIdx = cells.findIndex(
        (c) => /^\d{6,15}$/.test(c.replace(/\D/g, '')) && !/[a-zA-Z]{2,}/.test(c)
      );
      const ordered =
        nisnIdx !== -1
          ? [cells[nisnIdx], ...cells.filter((_, idx) => idx !== nisnIdx)]
          : cells;
      nisn = normalizeNisn(ordered[0] || '');
      nama = ordered[1] || '';
      const rest = ordered.slice(2).filter(Boolean);
      for (const item of rest) {
        if (isGenderToken(item)) {
          jkRaw = item;
        } else if (!kelas) {
          kelas = item;
        } else if (ruang === 'Belum Diatur') {
          ruang = item;
        } else if (!kodeUnik) {
          kodeUnik = item;
        }
      }
    }

    if (!nisn || !nama || seenNisn.has(nisn)) continue;
    seenNisn.add(nisn);

    const cleanCode = kodeUnik
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 24);

    results.push({
      nisn,
      nama: nama.slice(0, 80),
      kelas: (kelas.trim() || 'IX A').slice(0, 20),
      ruang: (ruang.trim() || 'Belum Diatur').slice(0, 40),
      jenisKelamin: normalizeGender(jkRaw),
      ...(cleanCode.length >= 4 ? { kodeUnik: cleanCode } : {}),
    });
  }

  return results;
}

function parseStudentLinesClient(lines: string[]): ParsedStudentDraft[] {
  const candidateRows: string[][] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length < 6) continue;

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
      const parts = line
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2 && parts.some((p) => /^\d{6,15}$/.test(p.replace(/\D/g, '')))) {
        candidateRows.push(parts);
        continue;
      }
    }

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
    let ruang = 'Belum Diatur';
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

  return parseStudentRowsClient(candidateRows);
}

function looksLikeTeacherHeader(row: string[]): boolean {
  const joined = row.map((c) => c.toLowerCase().trim()).join(' ');
  return (
    joined.includes('nama guru') ||
    joined.includes('nama lengkap') ||
    joined.includes('guru pengampu') ||
    (joined.includes('nama') &&
      (joined.includes('mapel') || joined.includes('mata pelajaran') || joined.includes('no')))
  );
}

function isIgnorableTeacherLine(text: string): boolean {
  const low = text.toLowerCase().trim();
  if (!low || low.length < 2) return true;
  if (/^\d+$/.test(low)) return true;
  if (
    /^(daftar|data|rekap|jadwal|smp|mts|tahun|semester|kurikulum|no\.?|nama\s*guru|mata\s*pelajaran|mapel)\b/i.test(
      low
    ) &&
    low.length < 55
  ) {
    return true;
  }
  return false;
}

function parseTeacherRowsClient(rows: string[][]): ParsedTeacherDraft[] {
  if (rows.length === 0) return [];

  let headerIdx = -1;
  for (let i = 0; i < Math.min(8, rows.length); i++) {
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
      else if (
        col.includes('mapel') ||
        col.includes('pelajaran') ||
        col.includes('bidang') ||
        col.includes('pengampu')
      ) {
        colMap.subject = i;
      }
    });
  }

  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const results: ParsedTeacherDraft[] = [];
  const seenNames = new Set<string>();

  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => (c ?? '').trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeTeacherHeader(row)) continue;

    let displayName = '';
    let subject = '';

    if (colMap.nama !== undefined) {
      displayName = row[colMap.nama] || '';
      if (colMap.subject !== undefined) subject = row[colMap.subject] || '';
    } else {
      const cells = row.length >= 2 && /^\d{1,3}\.?$/.test(row[0]) ? row.slice(1) : row;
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

function parseTeacherLinesClient(lines: string[]): ParsedTeacherDraft[] {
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

// ==================== PUBLIC CLIENT FALLBACK ENTRYPOINTS ====================

function isZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export async function parseQuestionFileClient(file: File): Promise<ParsedQuestionDraft[]> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const ab = await file.arrayBuffer();
  const bytes = new Uint8Array(ab);

  if (ext === 'xlsx' || (ext === 'xls' && isZipMagic(bytes))) {
    const sheets = await readXlsxAllSheetsRows(ab);
    for (const rows of sheets) {
      const parsed = parseQuestionSpreadsheetRowsClient(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }

  if (ext === 'csv' || ext === 'txt') {
    const text = new TextDecoder('utf-8').decode(bytes);
    const csvRows = parseCsvRowsClient(text);
    const fromSheet = parseQuestionSpreadsheetRowsClient(csvRows);
    if (fromSheet.length > 0) return fromSheet;
    return parseLinesToQuestionsClient(text);
  }

  if (ext === 'docx' || (ext === 'doc' && isZipMagic(bytes))) {
    const { tables, textWithImages } = await extractDocxClient(ab);
    for (const tbl of tables) {
      if (tbl.some((row) => looksLikeQuestionHeader(row))) {
        const fromTbl = parseQuestionSpreadsheetRowsClient(tbl);
        if (fromTbl.length > 0) return fromTbl;
      }
    }
    const fromLines = parseLinesToQuestionsClient(textWithImages);
    if (fromLines.length > 0) return fromLines;
    // Try tables as cell text fallback
    for (const tbl of tables) {
      const combined = tbl.flat().join('\n');
      const fromTblText = parseLinesToQuestionsClient(combined);
      if (fromTblText.length > 0) return fromTblText;
    }
    return [];
  }

  if (ext === 'doc' || ext === 'xls') {
    const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 512)).toLowerCase();
    if (head.includes('<html') || head.includes('<table') || head.includes('<p')) {
      const html = new TextDecoder('utf-8').decode(bytes);
      const tables = extractHtmlTablesClient(html);
      for (const tbl of tables) {
        if (tbl.some((r) => looksLikeQuestionHeader(r))) {
          const parsed = parseQuestionSpreadsheetRowsClient(tbl);
          if (parsed.length > 0) return parsed;
        }
      }
      return parseLinesToQuestionsClient(htmlToLinesClient(html).join('\n'));
    }
  }

  throw new Error(
    ext === 'pdf'
      ? 'Ekstraksi PDF membutuhkan layanan server aktif. Coba simpan ulang ke Word (.docx) atau Excel (.xlsx).'
      : 'Format file tidak didukung. Gunakan file .docx, .xlsx, .pdf, atau .csv.'
  );
}

export async function parseStudentRosterFileClient(file: File): Promise<ParsedStudentDraft[]> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const ab = await file.arrayBuffer();
  const bytes = new Uint8Array(ab);

  if (ext === 'xlsx' || (ext === 'xls' && isZipMagic(bytes))) {
    const sheets = await readXlsxAllSheetsRows(ab);
    for (const rows of sheets) {
      const parsed = parseStudentRowsClient(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }

  if (ext === 'csv' || ext === 'txt') {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseStudentRowsClient(parseCsvRowsClient(text));
  }

  if (ext === 'docx' || (ext === 'doc' && isZipMagic(bytes))) {
    const { tables, textWithImages } = await extractDocxClient(ab);
    for (const tbl of tables) {
      const parsed = parseStudentRowsClient(tbl);
      if (parsed.length > 0) return parsed;
    }
    const lines = textWithImages
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.includes(IMG_TOKEN_START));
    return parseStudentLinesClient(lines);
  }

  if (ext === 'doc' || ext === 'xls') {
    const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 512)).toLowerCase();
    if (head.includes('<html') || head.includes('<table') || head.includes('<p')) {
      const html = new TextDecoder('utf-8').decode(bytes);
      for (const tbl of extractHtmlTablesClient(html)) {
        const parsed = parseStudentRowsClient(tbl);
        if (parsed.length > 0) return parsed;
      }
      return parseStudentLinesClient(htmlToLinesClient(html));
    }
  }

  throw new Error(
    ext === 'pdf'
      ? 'Ekstraksi PDF membutuhkan layanan server aktif. Coba gunakan file .xlsx, .docx, atau .csv.'
      : 'Format file tidak didukung. Gunakan file .xlsx, .docx, .pdf, atau .csv.'
  );
}

export async function parseTeacherRosterFileClient(file: File): Promise<ParsedTeacherDraft[]> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const ab = await file.arrayBuffer();
  const bytes = new Uint8Array(ab);

  if (ext === 'xlsx' || (ext === 'xls' && isZipMagic(bytes))) {
    const sheets = await readXlsxAllSheetsRows(ab);
    for (const rows of sheets) {
      const parsed = parseTeacherRowsClient(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }

  if (ext === 'csv' || ext === 'txt') {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseTeacherRowsClient(parseCsvRowsClient(text));
  }

  if (ext === 'docx' || (ext === 'doc' && isZipMagic(bytes))) {
    const { tables, textWithImages } = await extractDocxClient(ab);
    for (const tbl of tables) {
      const parsed = parseTeacherRowsClient(tbl);
      if (parsed.length > 0) return parsed;
    }
    const lines = textWithImages
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.includes(IMG_TOKEN_START));
    return parseTeacherLinesClient(lines);
  }

  if (ext === 'doc' || ext === 'xls') {
    const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 512)).toLowerCase();
    if (head.includes('<html') || head.includes('<table') || head.includes('<p')) {
      const html = new TextDecoder('utf-8').decode(bytes);
      for (const tbl of extractHtmlTablesClient(html)) {
        const parsed = parseTeacherRowsClient(tbl);
        if (parsed.length > 0) return parsed;
      }
      return parseTeacherLinesClient(htmlToLinesClient(html));
    }
  }

  throw new Error(
    ext === 'pdf'
      ? 'Ekstraksi PDF membutuhkan layanan server aktif. Coba gunakan file .xlsx, .docx, atau .csv.'
      : 'Format file tidak didukung. Gunakan file .xlsx, .docx, .pdf, atau .csv.'
  );
}
