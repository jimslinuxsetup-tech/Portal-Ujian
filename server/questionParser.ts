import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import type { ParsedQuestionDraft, QuestionType } from '../src/types';

const IMG_TOKEN_START = '__IMG_TOKEN__';
const IMG_TOKEN_END = '__END_IMG__';
const LIST_PREFIX_START = '@@LIST_PREFIX__';
const LIST_PREFIX_END = '@@';

const SUPPORTED_RASTER_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
]);

function normalizeOptionKey(raw: string): number {
  const clean = raw.trim().toUpperCase();
  if (clean.startsWith('A') || clean === '1') return 0;
  if (clean.startsWith('B') || clean === '2') return 1;
  if (clean.startsWith('C') || clean === '3') return 2;
  if (clean.startsWith('D') || clean === '4') return 3;
  return 0;
}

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

function isUsableImageSrc(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (/^https:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function htmlToStructuredTextWithImages(rawHtml: string): string {
  let html = rawHtml
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  // Preserve <img> tags as standalone inline tokens
  html = html.replace(
    /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi,
    (_m, dqSrc: string | undefined, sqSrc: string | undefined) => {
      const src = (dqSrc ?? sqSrc ?? '').replace(/\s+/g, '').trim();
      if (!isUsableImageSrc(src)) return ' ';
      return `\n${IMG_TOKEN_START}${src}${IMG_TOKEN_END}\n`;
    }
  );

  // Preserve Word auto-numbered (<ol>) lists (both 1,2,3 and A,B,C,D)
  type ListFrame = { kind: 'ol' | 'ul'; type: string; count: number };
  const stack: ListFrame[] = [];
  html = html.replace(
    /<(\/?)(ol|ul|li)\b([^>]*)>/gi,
    (_m, closing: string, tagRaw: string, attrs: string) => {
      const tag = tagRaw.toLowerCase();
      if (tag === 'ol' || tag === 'ul') {
        if (closing) {
          stack.pop();
          return '\n';
        }
        const typeMatch = attrs.match(/\btype\s*=\s*["']?([A-Za-z0-9]+)["']?/i);
        stack.push({
          kind: tag,
          type: typeMatch ? typeMatch[1] : '1',
          count: 0,
        });
        return '\n';
      }

      // <li> or </li>
      if (closing) {
        return '\n';
      }
      const top = stack[stack.length - 1];
      if (!top || top.kind !== 'ol') {
        return '\n';
      }
      top.count += 1;
      let label = `${top.count}. `;
      if (top.type === 'A' || top.type === 'a') {
        const idx = top.count - 1;
        if (idx >= 0 && idx < 26) {
          label = `${String.fromCharCode(65 + idx)}. `;
        }
      }
      return `\n${LIST_PREFIX_START}${label}${LIST_PREFIX_END}`;
    }
  );

  // Structural line breaks and table cells
  html = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|tr|blockquote|section|article)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' ');

  // Remove remaining HTML tags and decode entities
  const plain = decodeHtmlEntities(html.replace(/<[^>]+>/g, ''));
  return plain;
}

function parseLinesToQuestions(rawText: string): ParsedQuestionDraft[] {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ');

  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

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

  // Regexes for Indonesian exam formatting
  const questionStartRe = /^(?:soal\s*(?:no\.?|nomor)?\s*)?(\d{1,3})\s*[.)]\s+(.+)$/i;
  const questionStartNumOnlyRe = /^(?:soal\s*(?:no\.?|nomor)?\s*)?(\d{1,3})\s*[.)]\s*$/i;
  const optionRe = /^\(?([A-Da-d])\s*[.)]\s+(.+)$/;
  const answerRe = /^(?:kunci(?:\s+jawaban)?|jawaban|rubrik)\s*[:=-]\s*(.+)$/i;
  const pointsRe = /^(?:bobot|poin|skor)\s*[:=-]\s*(\d+)/i;
  const imgTokenRe = /__IMG_TOKEN__(.+?)__END_IMG__/g;
  const listPrefixRe = /^@@LIST_PREFIX__(.+?)@@/;

  for (const rawLine of rawLines) {
    const lineImages: string[] = [];
    let line = rawLine
      .replace(imgTokenRe, (_m, src: string) => {
        if (isUsableImageSrc(src)) {
          lineImages.push(src);
        }
        return ' ';
      })
      .replace(/\s+/g, ' ')
      .trim();

    // Resolve optional list prefix from Word <ol>
    const listPrefixMatch = line.match(listPrefixRe);
    if (listPrefixMatch) {
      const prefix = listPrefixMatch[1];
      const remainder = line.slice(listPrefixMatch[0].length).trim();
      const alreadyHasPrefix =
        /^(?:soal\s*(?:no\.?|nomor)?\s*)?\d{1,3}\s*[.)]\s*/i.test(remainder) ||
        /^\(?[A-Da-d]\s*[.)]\s+/.test(remainder);
      line = alreadyHasPrefix ? remainder : `${prefix}${remainder}`.trim();
    }

    // Pure image line (e.g. an image paragraph inside a question)
    if (!line && lineImages.length > 0) {
      if (current && !current.imageUrl) {
        current.imageUrl = lineImages[0];
      }
      continue;
    }

    if (!line) continue;

    // Check explicit question start
    const qMatch = line.match(questionStartRe);
    const qNumOnlyMatch = !qMatch ? line.match(questionStartNumOnlyRe) : null;
    if (qMatch || qNumOnlyMatch) {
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

    if (!current) {
      // Ignore header lines/logos before Question 1 (e.g. "UJIAN SEKOLAH SMP")
      continue;
    }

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
      if (idx !== -1) {
        current.hasAnyOption = true;
        current.activeOptionIdx = idx;
        current.options[idx] = optMatch[2].trim();
        continue;
      }
    }

    // Continuation line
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

function parseSpreadsheetRows(rows: string[][]): ParsedQuestionDraft[] {
  if (rows.length === 0) return [];

  let startIdx = 0;
  const headerMap: Record<string, number> = {};
  const firstRowLower = rows[0].map((c) => c.toLowerCase().trim());

  const hasHeader = firstRowLower.some(
    (c) =>
      c.includes('pertanyaan') ||
      c.includes('soal') ||
      c.includes('question') ||
      c.includes('jenis') ||
      c.includes('opsi')
  );

  if (hasHeader) {
    startIdx = 1;
    firstRowLower.forEach((col, i) => {
      if (col.includes('jenis') || col.includes('tipe') || col === 'type') headerMap.type = i;
      else if (col.includes('pertanyaan') || col.includes('soal') || col.includes('question'))
        headerMap.prompt = i;
      else if (col === 'a' || col.includes('opsi a') || col.includes('pilihan a'))
        headerMap.optA = i;
      else if (col === 'b' || col.includes('opsi b') || col.includes('pilihan b'))
        headerMap.optB = i;
      else if (col === 'c' || col.includes('opsi c') || col.includes('pilihan c'))
        headerMap.optC = i;
      else if (col === 'd' || col.includes('opsi d') || col.includes('pilihan d'))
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

  const parsed: ParsedQuestionDraft[] = [];

  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    const rawType = (headerMap.type !== undefined ? row[headerMap.type] : row[0]) || '';
    const prompt = (headerMap.prompt !== undefined ? row[headerMap.prompt] : row[1]) || '';
    const optA = (headerMap.optA !== undefined ? row[headerMap.optA] : row[2]) || '';
    const optB = (headerMap.optB !== undefined ? row[headerMap.optB] : row[3]) || '';
    const optC = (headerMap.optC !== undefined ? row[headerMap.optC] : row[4]) || '';
    const optD = (headerMap.optD !== undefined ? row[headerMap.optD] : row[5]) || '';
    const answer = (headerMap.answer !== undefined ? row[headerMap.answer] : row[6]) || '';
    const rawPts = (headerMap.points !== undefined ? row[headerMap.points] : row[7]) || '';
    const rawImage = (headerMap.image !== undefined ? row[headerMap.image] : row[8]) || '';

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

    const imageUrl = isUsableImageSrc(rawImage) ? rawImage.trim() : undefined;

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

async function parseDocxWithImages(buffer: Buffer): Promise<ParsedQuestionDraft[]> {
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const mime = (image.contentType || '').toLowerCase();
        if (!SUPPORTED_RASTER_MIME.has(mime)) {
          return { src: '' };
        }
        const b64 = await image.readAsBase64String();
        return {
          src: `data:${mime};base64,${b64}`,
        };
      }),
    }
  );
  const structured = htmlToStructuredTextWithImages(html);
  const questions = parseLinesToQuestions(structured);
  if (questions.length > 0) {
    return questions;
  }
  // Fallback to raw text if HTML list structure produced nothing
  const { value: rawText } = await mammoth.extractRawText({ buffer });
  return parseLinesToQuestions(rawText);
}

export async function parseQuestionsFromFile(
  buffer: Buffer,
  filename: string
): Promise<ParsedQuestionDraft[]> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'docx') {
    return parseDocxWithImages(buffer);
  }

  if (ext === 'doc') {
    // Some .doc files exported from web/Word are actually ZIP (.docx) or HTML
    const isZipDocx =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04;
    if (isZipDocx) {
      return parseDocxWithImages(buffer);
    }
    const headText = buffer.subarray(0, 512).toString('utf8').toLowerCase();
    if (
      headText.includes('<html') ||
      headText.includes('<!doctype') ||
      headText.includes('<table') ||
      headText.includes('<p')
    ) {
      const structured = htmlToStructuredTextWithImages(buffer.toString('utf8'));
      return parseLinesToQuestions(structured);
    }
    throw new Error(
      'File .doc format lama (Word 97–2003) tidak mendukung ekstraksi gambar langsung. Simpan ulang file menjadi .docx (File → Simpan Sebagai → Word Document .docx) lalu unggah kembali.'
    );
  }

  if (ext === 'pdf') {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join('\n') : result.text;
    return parseLinesToQuestions(text || '');
  }

  if (ext === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];
    const rows: string[][] = [];
    sheet.eachRow((row) => {
      const vals = (row.values as ExcelJS.CellValue[]).slice(1).map(cellToString);
      rows.push(vals);
    });
    return parseSpreadsheetRows(rows);
  }

  if (ext === 'csv') {
    const text = buffer.toString('utf8');
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const rows = lines.map((line) => {
      const cols: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if ((ch === ',' || ch === ';') && !inQuotes) {
          cols.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cols.push(cur.trim());
      return cols;
    });
    return parseSpreadsheetRows(rows);
  }

  throw new Error(
    'Format file tidak didukung. Gunakan file .docx, .pdf, .xlsx, atau .csv.'
  );
}

export async function buildExcelQuestionTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Template Soal Ujian');

  sheet.columns = [
    { header: 'Jenis', key: 'jenis', width: 12 },
    { header: 'Pertanyaan', key: 'pertanyaan', width: 48 },
    { header: 'Opsi A', key: 'a', width: 22 },
    { header: 'Opsi B', key: 'b', width: 22 },
    { header: 'Opsi C', key: 'c', width: 22 },
    { header: 'Opsi D', key: 'd', width: 22 },
    { header: 'Kunci / Rubrik', key: 'kunci', width: 28 },
    { header: 'Bobot', key: 'bobot', width: 10 },
    { header: 'Gambar (URL Opsional)', key: 'gambar', width: 32 },
  ];

  sheet.addRow({
    jenis: 'PG',
    pertanyaan: 'Hasil dari 2x + 5 = 15. Nilai x yang memenuhi adalah ....',
    a: '3',
    b: '5',
    c: '7',
    d: '10',
    kunci: 'B',
    bobot: 10,
    gambar: '',
  });

  sheet.addRow({
    jenis: 'ESAI',
    pertanyaan: 'Jelaskan secara singkat 3 faktor yang memengaruhi laju fotosintesis pada tumbuhan!',
    a: '',
    b: '',
    c: '',
    d: '',
    kunci: 'Intensitas cahaya, konsentrasi CO2, suhu, dan ketersediaan air.',
    bobot: 20,
    gambar: '',
  });

  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}
