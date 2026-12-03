// server.ts
import dotenv from "dotenv";
import express from "express";
import multer from "multer";
import path from "path";
import { createServer as createViteServer } from "vite";

// server/questionParser.ts
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { extractText } from "unpdf";
var IMG_TOKEN_START = "__IMG_TOKEN__";
var IMG_TOKEN_END = "__END_IMG__";
var LIST_PREFIX_START = "@@LIST_PREFIX__";
var LIST_PREFIX_END = "@@";
var SUPPORTED_RASTER_MIME = /* @__PURE__ */ new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/bmp"
]);
function normalizeOptionKey(raw) {
  const clean = raw.trim().toUpperCase();
  if (clean.startsWith("A") || clean === "1") return 0;
  if (clean.startsWith("B") || clean === "2") return 1;
  if (clean.startsWith("C") || clean === "3") return 2;
  if (clean.startsWith("D") || clean === "4") return 3;
  return 0;
}
function decodeHtmlEntities(input) {
  return input.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#(\d+);/g, (_m, dec) => {
    const code = Number(dec);
    return Number.isFinite(code) ? String.fromCharCode(code) : "";
  }).replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
    const code = Number.parseInt(hex, 16);
    return Number.isFinite(code) ? String.fromCharCode(code) : "";
  });
}
function isUsableImageSrc(src) {
  const trimmed = src.replace(/\s+/g, "").trim();
  if (!trimmed) return false;
  if (/^https:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}
function stripHtmlBasic(raw) {
  return decodeHtmlEntities(
    raw.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|div|li)>/gi, "\n").replace(/<[^>]+>/g, " ")
  ).replace(/[ \t]+/g, " ").replace(/\n+/g, "\n").trim();
}
function extractHtmlTables(html) {
  const tables = [];
  const tableMatches = html.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];
  for (const tbl of tableMatches) {
    const rows = [];
    const trMatches = tbl.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];
    for (const tr of trMatches) {
      const cells = [];
      const cellMatches = tr.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) ?? [];
      for (const cell of cellMatches) {
        cells.push(stripHtmlBasic(cell));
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
function htmlToStructuredTextWithImages(rawHtml) {
  let html = rawHtml.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
  html = html.replace(
    /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi,
    (_m, dqSrc, sqSrc) => {
      const src = (dqSrc ?? sqSrc ?? "").replace(/\s+/g, "").trim();
      if (!isUsableImageSrc(src)) return " ";
      return `
${IMG_TOKEN_START}${src}${IMG_TOKEN_END}
`;
    }
  );
  const stack = [];
  html = html.replace(
    /<(\/?)(ol|ul|li)\b([^>]*)>/gi,
    (_m, closing, tagRaw, attrs) => {
      const tag = tagRaw.toLowerCase();
      if (tag === "ol" || tag === "ul") {
        if (closing) {
          stack.pop();
          return "\n";
        }
        const typeMatch = attrs.match(/\btype\s*=\s*["']?([A-Za-z0-9]+)["']?/i);
        stack.push({
          kind: tag,
          type: typeMatch ? typeMatch[1] : "1",
          count: 0
        });
        return "\n";
      }
      if (closing) {
        return "\n";
      }
      const top = stack[stack.length - 1];
      if (!top || top.kind !== "ol") {
        return "\n";
      }
      top.count += 1;
      let label = `${top.count}. `;
      const olDepth = stack.filter((s) => s.kind === "ol").length;
      if (top.type === "A" || top.type === "a" || olDepth >= 2 && top.count <= 5) {
        const idx = top.count - 1;
        if (idx >= 0 && idx < 26) {
          label = `${String.fromCharCode(65 + idx)}. `;
        }
      }
      return `
${LIST_PREFIX_START}${label}${LIST_PREFIX_END}`;
    }
  );
  html = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|div|h[1-6]|tr|td|th|blockquote|section|article)>/gi, "\n");
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "));
}
function splitInlineExamTokens(line) {
  let work = line.replace(
    /\s+((?:kunci(?:\s+jawaban)?|jawaban(?:\s+benar)?|rubrik)\s*[:=-]\s*.+)$/i,
    "\n$1"
  );
  const markerMatches = work.match(/(?:^|\s)\(?[A-Da-d][.)]\s+\S/g);
  if (markerMatches && markerMatches.length >= 2) {
    work = work.replace(/\s+(?=\(?[A-Da-d][.)]\s+\S)/g, "\n");
  } else {
    const qPlusOpt = work.match(
      /^(?:soal\s*(?:no\.?|nomor)?\s*)?\d{1,3}\s*[.)]\s*.+\s+\(?[A-Da-d][.)]\s+\S/i
    );
    if (qPlusOpt) {
      work = work.replace(/\s+(?=\(?[A-Da-d][.)]\s+\S)/g, "\n");
    }
  }
  return work.split("\n").map((s) => s.trim()).filter(Boolean);
}
function parseLinesToQuestions(rawText) {
  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\u00A0/g, " ");
  const rawLines = normalized.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  const results = [];
  let current = null;
  const flushCurrent = () => {
    if (!current) return;
    let rawPrompt = current.promptLines.join(" ").trim();
    if (!rawPrompt && current.imageUrl) {
      rawPrompt = "Perhatikan gambar berikut!";
    }
    if (!rawPrompt) {
      current = null;
      return;
    }
    const isEssay = current.explicitType === "ESAI" || !current.hasAnyOption && current.explicitType !== "PG";
    if (isEssay) {
      results.push({
        type: "ESAI",
        prompt: rawPrompt,
        options: ["", "", "", ""],
        correctIndex: 0,
        essayRubric: current.answerRaw.trim(),
        points: current.points ?? 20,
        ...current.imageUrl ? { imageUrl: current.imageUrl } : {}
      });
    } else {
      const filledOptions = current.options.map(
        (opt, idx) => opt.trim() ? opt.trim() : `Pilihan ${["A", "B", "C", "D"][idx]}`
      );
      results.push({
        type: "PG",
        prompt: rawPrompt,
        options: filledOptions,
        correctIndex: normalizeOptionKey(current.answerRaw || "A"),
        essayRubric: "",
        points: current.points ?? 10,
        ...current.imageUrl ? { imageUrl: current.imageUrl } : {}
      });
    }
    current = null;
  };
  const questionStartRe = /^(?:soal\s*(?:no\.?|nomor)?\s*|\(?\s*)?(\d{1,3})\s*[.)]\s*(.+)$/i;
  const questionStartNumOnlyRe = /^(?:soal\s*(?:no\.?|nomor)?\s*|\(?\s*)?(\d{1,3})\s*[.)]\s*$/i;
  const optionRe = /^\(?([A-Da-d])\s*[.):]\s*(.+)$/;
  const answerRe = /^(?:kunci(?:\s+jawaban)?|jawaban(?:\s+benar)?|rubrik)\s*[:=-]\s*(.+)$/i;
  const pointsRe = /^(?:bobot|poin|skor)\s*[:=-]\s*(\d+)/i;
  const imgTokenRe = /__IMG_TOKEN__(.+?)__END_IMG__/g;
  const listPrefixRe = /^@@LIST_PREFIX__(.+?)@@/;
  const resolvedLines = [];
  for (const rawLine of rawLines) {
    const lineImages = [];
    let line = rawLine.replace(imgTokenRe, (_m, src) => {
      if (isUsableImageSrc(src)) {
        lineImages.push(src.replace(/\s+/g, ""));
      }
      return " ";
    }).replace(/\s+/g, " ").trim();
    const listPrefixMatch = line.match(listPrefixRe);
    if (listPrefixMatch) {
      const prefix = listPrefixMatch[1];
      const remainder = line.slice(listPrefixMatch[0].length).trim();
      const alreadyHasPrefix = /^(?:soal\s*(?:no\.?|nomor)?\s*)?\d{1,3}\s*[.)]\s*/i.test(remainder) || /^\(?[A-Da-d]\s*[.):]\s*/.test(remainder);
      line = alreadyHasPrefix ? remainder : `${prefix}${remainder}`.trim();
    }
    if (!line) {
      if (lineImages.length > 0) {
        resolvedLines.push({ text: "", images: lineImages });
      }
      continue;
    }
    const parts = splitInlineExamTokens(line);
    parts.forEach((part, idx) => {
      resolvedLines.push({
        text: part,
        images: idx === 0 ? lineImages : []
      });
    });
  }
  for (const entry of resolvedLines) {
    const { text: line, images: lineImages } = entry;
    if (!line && lineImages.length > 0) {
      if (current && !current.imageUrl) {
        current.imageUrl = lineImages[0];
      }
      continue;
    }
    if (!line) continue;
    const qMatch = line.match(questionStartRe);
    const qNum = qMatch ? Number(qMatch[1]) : 0;
    const qNumOnlyMatch = !qMatch ? line.match(questionStartNumOnlyRe) : null;
    const isLikelyQ = qMatch && qNum >= 1 && qNum <= 250 && qMatch[2].trim().length > 0 || Boolean(qNumOnlyMatch);
    if (isLikelyQ) {
      flushCurrent();
      let promptText = qMatch ? qMatch[2].trim() : "";
      let explicitType = null;
      if (promptText) {
        if (/^\[?\s*(?:esai|essay|uraian)\s*\]?/i.test(promptText)) {
          explicitType = "ESAI";
          promptText = promptText.replace(/^\[?\s*(?:esai|essay|uraian)\s*\]?\s*[:-]?\s*/i, "").trim();
        } else if (/^\[?\s*(?:pg|pilihan\s*ganda)\s*\]?/i.test(promptText)) {
          explicitType = "PG";
          promptText = promptText.replace(/^\[?\s*(?:pg|pilihan\s*ganda)\s*\]?\s*[:-]?\s*/i, "").trim();
        }
      }
      current = {
        promptLines: promptText ? [promptText] : [],
        options: ["", "", "", ""],
        hasAnyOption: false,
        activeOptionIdx: null,
        answerRaw: "",
        explicitType,
        points: null,
        ...lineImages.length > 0 ? { imageUrl: lineImages[0] } : {}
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
      const idx = ["A", "B", "C", "D"].indexOf(optMatch[1].toUpperCase());
      if (idx !== -1 && optMatch[2].trim().length > 0) {
        current.hasAnyOption = true;
        current.activeOptionIdx = idx;
        current.options[idx] = optMatch[2].trim();
        continue;
      }
    }
    if (current.activeOptionIdx !== null) {
      current.options[current.activeOptionIdx] = `${current.options[current.activeOptionIdx]} ${line}`.trim();
    } else {
      current.promptLines.push(line);
    }
  }
  flushCurrent();
  return results;
}
function cellToString(val) {
  if (val === null || val === void 0) return "";
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val).trim();
  }
  if (typeof val === "object") {
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join("").trim();
    }
    if ("result" in val && val.result !== void 0) {
      return String(val.result).trim();
    }
  }
  return "";
}
function looksLikeQuestionHeader(row) {
  const joined = row.map((c) => c.toLowerCase().trim()).join(" ");
  return joined.includes("pertanyaan") || joined.includes("soal") || joined.includes("question") || joined.includes("opsi a") && joined.includes("opsi b") || joined.includes("jenis") && (joined.includes("kunci") || joined.includes("bobot"));
}
function parseSpreadsheetRows(rows) {
  if (rows.length === 0) return [];
  let headerIdx = -1;
  for (let i = 0; i < Math.min(8, rows.length); i++) {
    if (looksLikeQuestionHeader(rows[i])) {
      headerIdx = i;
      break;
    }
  }
  const headerMap = {};
  if (headerIdx !== -1) {
    rows[headerIdx].forEach((rawCol, i) => {
      const col = rawCol.toLowerCase().trim();
      if (!col) return;
      if (col === "no" || col === "nomor" || col === "no.") headerMap.no = i;
      else if (col.includes("jenis") || col.includes("tipe") || col === "type") headerMap.type = i;
      else if (col.includes("pertanyaan") || col.includes("soal") || col.includes("question"))
        headerMap.prompt = i;
      else if (col === "a" || col.includes("opsi a") || col.includes("pilihan a") || col.includes("jawaban a"))
        headerMap.optA = i;
      else if (col === "b" || col.includes("opsi b") || col.includes("pilihan b") || col.includes("jawaban b"))
        headerMap.optB = i;
      else if (col === "c" || col.includes("opsi c") || col.includes("pilihan c") || col.includes("jawaban c"))
        headerMap.optC = i;
      else if (col === "d" || col.includes("opsi d") || col.includes("pilihan d") || col.includes("jawaban d"))
        headerMap.optD = i;
      else if (col.includes("kunci") || col.includes("jawaban") || col.includes("answer") || col.includes("rubrik"))
        headerMap.answer = i;
      else if (col.includes("bobot") || col.includes("poin") || col.includes("skor"))
        headerMap.points = i;
      else if (col.includes("gambar") || col.includes("image") || col.includes("foto"))
        headerMap.image = i;
    });
  }
  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const parsed = [];
  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => (c ?? "").trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeQuestionHeader(row)) continue;
    const effectiveRow = headerIdx === -1 && row.length >= 3 && /^\d{1,3}\.?$/.test(row[0]) ? row.slice(1) : row;
    const rawType = headerMap.type !== void 0 ? row[headerMap.type] || "" : headerIdx === -1 ? effectiveRow[0] || "" : "";
    const prompt = headerMap.prompt !== void 0 ? row[headerMap.prompt] || "" : effectiveRow[1] || "";
    const optA = headerMap.optA !== void 0 ? row[headerMap.optA] || "" : effectiveRow[2] || "";
    const optB = headerMap.optB !== void 0 ? row[headerMap.optB] || "" : effectiveRow[3] || "";
    const optC = headerMap.optC !== void 0 ? row[headerMap.optC] || "" : effectiveRow[4] || "";
    const optD = headerMap.optD !== void 0 ? row[headerMap.optD] || "" : effectiveRow[5] || "";
    const answer = headerMap.answer !== void 0 ? row[headerMap.answer] || "" : effectiveRow[6] || "";
    const rawPts = headerMap.points !== void 0 ? row[headerMap.points] || "" : effectiveRow[7] || "";
    const rawImage = headerMap.image !== void 0 ? row[headerMap.image] || "" : effectiveRow[8] || "";
    const finalPrompt = headerMap.prompt !== void 0 ? prompt : rawType.length > 15 && !/^(pg|pilihan|esai|essay|uraian)/i.test(rawType) ? rawType : prompt;
    if (!finalPrompt.trim()) continue;
    const cleanTypeUpper = rawType.trim().toUpperCase();
    const hasOptions = Boolean(optA.trim() || optB.trim() || optC.trim() || optD.trim());
    const isEssay = cleanTypeUpper.includes("ESAI") || cleanTypeUpper.includes("ESSAY") || cleanTypeUpper.includes("URAIAN") || !hasOptions && !cleanTypeUpper.includes("PG");
    const numericPts = Number(rawPts);
    const points = Number.isFinite(numericPts) && numericPts >= 1 && numericPts <= 100 ? Math.round(numericPts) : isEssay ? 20 : 10;
    const imageUrl = isUsableImageSrc(rawImage) ? rawImage.replace(/\s+/g, "").trim() : void 0;
    if (isEssay) {
      parsed.push({
        type: "ESAI",
        prompt: finalPrompt.trim(),
        options: ["", "", "", ""],
        correctIndex: 0,
        essayRubric: answer.trim(),
        points,
        ...imageUrl ? { imageUrl } : {}
      });
    } else {
      parsed.push({
        type: "PG",
        prompt: finalPrompt.trim(),
        options: [
          optA.trim() || "Pilihan A",
          optB.trim() || "Pilihan B",
          optC.trim() || "Pilihan C",
          optD.trim() || "Pilihan D"
        ],
        correctIndex: normalizeOptionKey(answer || "A"),
        essayRubric: "",
        points,
        ...imageUrl ? { imageUrl } : {}
      });
    }
  }
  return parsed;
}
function parseCsvTextToRows(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.map((line) => {
    const delimiter = line.includes(";") && !line.includes(",") ? ";" : line.includes("	") ? "	" : ",";
    const cols = [];
    let cur = "";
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
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  });
}
async function parseDocxWithImages(buffer) {
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        try {
          const mime = (image.contentType || "").toLowerCase();
          if (!SUPPORTED_RASTER_MIME.has(mime)) {
            return { src: "" };
          }
          const b64 = await image.readAsBase64String();
          return {
            src: `data:${mime};base64,${b64}`
          };
        } catch {
          return { src: "" };
        }
      })
    }
  );
  const tables = extractHtmlTables(html);
  for (const tbl of tables) {
    if (tbl.some((row) => looksLikeQuestionHeader(row))) {
      const fromTable = parseSpreadsheetRows(tbl);
      if (fromTable.length > 0) return fromTable;
    }
  }
  const structured = htmlToStructuredTextWithImages(html);
  const questions = parseLinesToQuestions(structured);
  if (questions.length > 0) {
    return questions;
  }
  const { value: rawText } = await mammoth.extractRawText({ buffer });
  return parseLinesToQuestions(rawText);
}
async function parseQuestionsFromFile(buffer, filename) {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const isZipMagic = buffer.length >= 4 && buffer[0] === 80 && buffer[1] === 75 && buffer[2] === 3 && buffer[3] === 4;
  if (ext === "docx") {
    return parseDocxWithImages(buffer);
  }
  if (ext === "doc") {
    if (isZipMagic) {
      return parseDocxWithImages(buffer);
    }
    const headText = buffer.subarray(0, 512).toString("utf8").toLowerCase();
    if (headText.includes("<html") || headText.includes("<!doctype") || headText.includes("<table") || headText.includes("<p")) {
      const html = buffer.toString("utf8");
      for (const tbl of extractHtmlTables(html)) {
        if (tbl.some((row) => looksLikeQuestionHeader(row))) {
          const parsed = parseSpreadsheetRows(tbl);
          if (parsed.length > 0) return parsed;
        }
      }
      return parseLinesToQuestions(htmlToStructuredTextWithImages(html));
    }
    throw new Error(
      "File .doc format lama (Word 97\u20132003) tidak mendukung ekstraksi langsung. Simpan ulang file menjadi .docx (File \u2192 Simpan Sebagai \u2192 Word Document .docx) lalu unggah kembali."
    );
  }
  if (ext === "pdf") {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join("\n") : result.text;
    const cleanText = (text || "").trim();
    if (!cleanText) {
      throw new Error(
        "PDF tidak memiliki teks yang bisa dibaca (kemungkinan PDF hasil scan/gambar). Simpan ke Word (.docx) atau Excel (.xlsx) lalu unggah kembali."
      );
    }
    return parseLinesToQuestions(cleanText);
  }
  if (ext === "xlsx" || ext === "xls" && isZipMagic) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    for (const sheet of workbook.worksheets) {
      const rows = [];
      sheet.eachRow((row) => {
        const maxCols = Math.max(row.cellCount, sheet.columnCount, 9);
        const vals = [];
        for (let c = 1; c <= maxCols; c++) {
          vals.push(cellToString(row.getCell(c).value));
        }
        if (vals.some((v) => v.length > 0)) {
          rows.push(vals);
        }
      });
      const parsed = parseSpreadsheetRows(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }
  if (ext === "xls") {
    const head = buffer.subarray(0, 512).toString("utf8").toLowerCase();
    if (head.includes("<html") || head.includes("<table")) {
      const html = buffer.toString("utf8");
      for (const tbl of extractHtmlTables(html)) {
        const parsed = parseSpreadsheetRows(tbl);
        if (parsed.length > 0) return parsed;
      }
    }
    throw new Error(
      "Format .xls lama (Excel 97\u20132003) belum didukung. Simpan ulang file menjadi .xlsx atau .csv lalu unggah kembali."
    );
  }
  if (ext === "csv" || ext === "txt") {
    const text = buffer.toString("utf8");
    const fromSheet = parseSpreadsheetRows(parseCsvTextToRows(text));
    if (fromSheet.length > 0) return fromSheet;
    return parseLinesToQuestions(text);
  }
  throw new Error(
    "Format file tidak didukung. Gunakan file .docx, .pdf, .xlsx, atau .csv."
  );
}
async function buildExcelQuestionTemplate() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Template Soal Ujian");
  sheet.columns = [
    { header: "Jenis", key: "jenis", width: 12 },
    { header: "Pertanyaan", key: "pertanyaan", width: 48 },
    { header: "Opsi A", key: "a", width: 22 },
    { header: "Opsi B", key: "b", width: 22 },
    { header: "Opsi C", key: "c", width: 22 },
    { header: "Opsi D", key: "d", width: 22 },
    { header: "Kunci / Rubrik", key: "kunci", width: 28 },
    { header: "Bobot", key: "bobot", width: 10 },
    { header: "Gambar (URL Opsional)", key: "gambar", width: 32 }
  ];
  sheet.addRow({
    jenis: "PG",
    pertanyaan: "Hasil dari 2x + 5 = 15. Nilai x yang memenuhi adalah ....",
    a: "3",
    b: "5",
    c: "7",
    d: "10",
    kunci: "B",
    bobot: 10,
    gambar: ""
  });
  sheet.addRow({
    jenis: "ESAI",
    pertanyaan: "Jelaskan secara singkat 3 faktor yang memengaruhi laju fotosintesis pada tumbuhan!",
    a: "",
    b: "",
    c: "",
    d: "",
    kunci: "Intensitas cahaya, konsentrasi CO2, suhu, dan ketersediaan air.",
    bobot: 20,
    gambar: ""
  });
  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

// server/rosterParser.ts
import ExcelJS2 from "exceljs";
import mammoth2 from "mammoth";
import { extractText as extractText2 } from "unpdf";
function decodeHtmlEntities2(input) {
  return input.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#(\d+);/g, (_m, dec) => {
    const code = Number(dec);
    return Number.isFinite(code) ? String.fromCharCode(code) : "";
  }).replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
    const code = Number.parseInt(hex, 16);
    return Number.isFinite(code) ? String.fromCharCode(code) : "";
  });
}
function stripHtml(raw) {
  return decodeHtmlEntities2(raw.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}
function extractHtmlTables2(html) {
  const tables = [];
  const tableMatches = html.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];
  for (const tbl of tableMatches) {
    const rows = [];
    const trMatches = tbl.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];
    for (const tr of trMatches) {
      const cells = [];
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
function htmlToLines(rawHtml) {
  const cleaned = rawHtml.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|div|h[1-6]|tr|li|blockquote|section|article)>/gi, "\n").replace(/<\/(?:td|th)>/gi, " | ");
  return decodeHtmlEntities2(cleaned.replace(/<[^>]+>/g, " ")).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}
function cellToString2(val) {
  if (val === null || val === void 0) return "";
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val).trim();
  }
  if (typeof val === "object") {
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join("").trim();
    }
    if ("result" in val && val.result !== void 0) {
      return String(val.result).trim();
    }
  }
  return "";
}
function parseCsvToRows(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.map((line) => {
    const delimiter = line.includes(";") && !line.includes(",") ? ";" : line.includes("	") ? "	" : ",";
    const cols = [];
    let cur = "";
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
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  });
}
async function extractTextAndTablesFromBuffer(buffer, filename) {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const isZipMagic = buffer.length >= 4 && buffer[0] === 80 && buffer[1] === 75 && buffer[2] === 3 && buffer[3] === 4;
  if (ext === "xlsx" || ext === "xls" && isZipMagic) {
    const workbook = new ExcelJS2.Workbook();
    await workbook.xlsx.load(buffer);
    const sheets = [];
    for (const sheet of workbook.worksheets) {
      const rows = [];
      sheet.eachRow((row) => {
        const maxCols = Math.max(row.cellCount, sheet.columnCount, 6);
        const vals = [];
        for (let c = 1; c <= maxCols; c++) {
          vals.push(cellToString2(row.getCell(c).value));
        }
        if (vals.some((v) => v.length > 0)) rows.push(vals);
      });
      if (rows.length > 0) sheets.push(rows);
    }
    return { kind: "sheet", sheets, tables: [], lines: [] };
  }
  if (ext === "xls") {
    const head = buffer.subarray(0, 512).toString("utf8").toLowerCase();
    if (head.includes("<html") || head.includes("<table")) {
      const html = buffer.toString("utf8");
      return {
        kind: "doc",
        sheets: [],
        tables: extractHtmlTables2(html),
        lines: htmlToLines(html)
      };
    }
    throw new Error(
      "Format .xls lama (Excel 97\u20132003) belum didukung. Simpan ulang file menjadi .xlsx atau .csv lalu unggah kembali."
    );
  }
  if (ext === "csv" || ext === "txt") {
    const rows = parseCsvToRows(buffer.toString("utf8"));
    return { kind: "sheet", sheets: [rows], tables: [], lines: [] };
  }
  if (ext === "docx") {
    const { value: html } = await mammoth2.convertToHtml({ buffer });
    const tables = extractHtmlTables2(html);
    const lines = htmlToLines(html);
    if (lines.length === 0) {
      const { value: raw } = await mammoth2.extractRawText({ buffer });
      return {
        kind: "doc",
        sheets: [],
        tables,
        lines: raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      };
    }
    return { kind: "doc", sheets: [], tables, lines };
  }
  if (ext === "doc") {
    if (isZipMagic) {
      const { value: html } = await mammoth2.convertToHtml({ buffer });
      return {
        kind: "doc",
        sheets: [],
        tables: extractHtmlTables2(html),
        lines: htmlToLines(html)
      };
    }
    const head = buffer.subarray(0, 512).toString("utf8").toLowerCase();
    if (head.includes("<html") || head.includes("<table") || head.includes("<p")) {
      const html = buffer.toString("utf8");
      return {
        kind: "doc",
        sheets: [],
        tables: extractHtmlTables2(html),
        lines: htmlToLines(html)
      };
    }
    throw new Error(
      "File .doc format lama (Word 97\u20132003) tidak didukung langsung. Simpan ulang file menjadi .docx (Word Document) atau .xlsx lalu unggah kembali."
    );
  }
  if (ext === "pdf") {
    const result = await extractText2(new Uint8Array(buffer), { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join("\n") : result.text;
    const lines = (text || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (lines.length === 0) {
      throw new Error(
        "PDF tidak memiliki teks yang bisa dibaca (kemungkinan PDF hasil scan/gambar). Gunakan file .xlsx atau .docx agar dapat terbaca."
      );
    }
    return { kind: "doc", sheets: [], tables: [], lines };
  }
  throw new Error(
    "Format file tidak didukung. Gunakan file .xlsx, .docx, .pdf, atau .csv."
  );
}
function normalizeGender(raw) {
  const clean = raw.trim().toUpperCase();
  if (clean === "P" || clean.startsWith("PEREMPUAN") || clean === "PR" || clean === "W" || clean === "F") {
    return "P";
  }
  return "L";
}
function normalizeNisn(raw) {
  const digits = raw.replace(/\D/g, "");
  if (/^\d{6,15}$/.test(digits)) return digits;
  return "";
}
function looksLikeStudentHeader(row) {
  const joined = row.map((c) => c.toLowerCase().trim()).join(" ");
  return joined.includes("nisn") || joined.includes("nama siswa") || joined.includes("nama lengkap") || joined.includes("nama") && (joined.includes("kelas") || joined.includes("ruang"));
}
function parseStudentRows(rows) {
  if (rows.length === 0) return [];
  let headerIdx = -1;
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    if (looksLikeStudentHeader(rows[i])) {
      headerIdx = i;
      break;
    }
  }
  const colMap = {};
  if (headerIdx !== -1) {
    rows[headerIdx].forEach((rawCol, i) => {
      const col = rawCol.toLowerCase().trim();
      if (col.includes("nisn") || col === "nis") colMap.nisn = i;
      else if (col.includes("nama")) colMap.nama = i;
      else if (col.includes("kelas") || col === "kls" || col.includes("rombel")) colMap.kelas = i;
      else if (col.includes("ruang") || col.includes("lab") || col.includes("sesi")) colMap.ruang = i;
      else if (col === "jk" || col.includes("(l/p)") || col.includes("l/p") || col.includes("kelamin") || col.includes("gender") || /\bjk\b/.test(col))
        colMap.jk = i;
      else if (col.includes("kode") || col === "pin" || col.includes("token")) colMap.kode = i;
    });
  }
  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const results = [];
  const seenNisn = /* @__PURE__ */ new Set();
  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => c.trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeStudentHeader(row)) continue;
    let nisn = "";
    let nama = "";
    let kelas = "IX A";
    let ruang = "Lab Komputer 1";
    let jkRaw = "L";
    let kodeUnik = "";
    if (colMap.nisn !== void 0 || colMap.nama !== void 0) {
      nisn = normalizeNisn(colMap.nisn !== void 0 ? row[colMap.nisn] || "" : "");
      nama = (colMap.nama !== void 0 ? row[colMap.nama] || "" : "").trim();
      if (colMap.kelas !== void 0 && row[colMap.kelas]) kelas = row[colMap.kelas];
      if (colMap.ruang !== void 0 && row[colMap.ruang]) ruang = row[colMap.ruang];
      if (colMap.jk !== void 0 && row[colMap.jk]) jkRaw = row[colMap.jk];
      if (colMap.kode !== void 0 && row[colMap.kode]) kodeUnik = row[colMap.kode];
    } else {
      const cells = row.length >= 3 && /^\d{1,3}\.?$/.test(row[0]) ? row.slice(1) : row;
      const nisnIdx = cells.findIndex((c) => /^\d{6,15}$/.test(c.replace(/\D/g, "")) && !/[a-zA-Z]{2,}/.test(c));
      if (nisnIdx !== -1) {
        nisn = normalizeNisn(cells[nisnIdx]);
        const remaining = cells.filter((_, idx) => idx !== nisnIdx);
        nama = remaining[0] || "";
        if (remaining[1]) kelas = remaining[1];
        if (remaining[2]) ruang = remaining[2];
        if (remaining[3]) jkRaw = remaining[3];
        if (remaining[4]) kodeUnik = remaining[4];
      } else {
        nisn = normalizeNisn(cells[0] || "");
        nama = cells[1] || "";
        if (cells[2]) kelas = cells[2];
        if (cells[3]) ruang = cells[3];
        if (cells[4]) jkRaw = cells[4];
        if (cells[5]) kodeUnik = cells[5];
      }
    }
    if (!nisn || !nama || seenNisn.has(nisn)) continue;
    seenNisn.add(nisn);
    const cleanCode = kodeUnik.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
    results.push({
      nisn,
      nama: nama.slice(0, 80),
      kelas: (kelas.trim() || "IX A").slice(0, 20),
      ruang: (ruang.trim() || "Lab Komputer 1").slice(0, 40),
      jenisKelamin: normalizeGender(jkRaw),
      ...cleanCode.length >= 4 ? { kodeUnik: cleanCode } : {}
    });
  }
  return results;
}
function parseStudentLines(lines) {
  const candidateRows = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length < 6) continue;
    if (line.includes("|") || line.includes(";") || line.includes("	")) {
      const parts = line.split(/\s*[|;\t]\s*/).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        candidateRows.push(parts);
        continue;
      }
    }
    if (line.includes(",")) {
      const parts = line.split(",").map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2 && parts.some((p) => /^\d{6,15}$/.test(p.replace(/\D/g, "")))) {
        candidateRows.push(parts);
        continue;
      }
    }
    if (/\s+[-–—]\s+/.test(line)) {
      const parts = line.replace(/^\d{1,3}[.)]\s+/, "").split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2 && parts.some((p) => /^\d{6,15}$/.test(p.replace(/\D/g, "")))) {
        candidateRows.push(parts);
        continue;
      }
    }
    const nisnMatch = line.match(/\b(\d{6,15})\b/);
    if (!nisnMatch) continue;
    const nisn = nisnMatch[1];
    let rest = line.replace(/^\d{1,3}[.)]?\s+/, "").replace(nisn, " ").replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
    if (!rest) continue;
    let jk = "L";
    const jkMatch = rest.match(/\b(L|P|Laki-laki|Perempuan)\b$/i);
    if (jkMatch) {
      jk = jkMatch[1];
      rest = rest.slice(0, jkMatch.index).trim();
    }
    let kelas = "IX A";
    let ruang = "Lab Komputer 1";
    const kelasMatch = rest.match(/\b(VII|VIII|IX|7|8|9)\s*[-.]?\s*([A-Z])?\b/i);
    if (kelasMatch && kelasMatch.index !== void 0) {
      const gradeRaw = kelasMatch[1].toUpperCase();
      const grade = gradeRaw === "7" ? "VII" : gradeRaw === "8" ? "VIII" : gradeRaw === "9" ? "IX" : gradeRaw;
      const letter = kelasMatch[2] ? kelasMatch[2].toUpperCase() : "A";
      kelas = `${grade} ${letter}`;
      const afterKelas = rest.slice(kelasMatch.index + kelasMatch[0].length).trim();
      const beforeKelas = rest.slice(0, kelasMatch.index).trim();
      rest = beforeKelas || rest;
      if (afterKelas) {
        ruang = afterKelas.replace(/^[-–|,:\s]+/, "").slice(0, 40) || ruang;
      }
    }
    const nama = rest.replace(/^[-–|,:\s]+|[-–|,:\s]+$/g, "").trim();
    if (nama) {
      candidateRows.push([nisn, nama, kelas, ruang, jk]);
    }
  }
  return parseStudentRows(candidateRows);
}
async function parseStudentsFromFile(buffer, filename) {
  const extracted = await extractTextAndTablesFromBuffer(buffer, filename);
  if (extracted.kind === "sheet") {
    for (const rows of extracted.sheets) {
      const parsed = parseStudentRows(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }
  const fromTables = [];
  for (const tbl of extracted.tables) {
    fromTables.push(...parseStudentRows(tbl));
  }
  if (fromTables.length > 0) {
    const dedup = /* @__PURE__ */ new Map();
    for (const s of fromTables) {
      if (!dedup.has(s.nisn)) dedup.set(s.nisn, s);
    }
    return Array.from(dedup.values());
  }
  return parseStudentLines(extracted.lines);
}
function looksLikeTeacherHeader(row) {
  const joined = row.map((c) => c.toLowerCase().trim()).join(" ");
  return joined.includes("nama guru") || joined.includes("nama lengkap") || joined.includes("guru pengampu") || joined.includes("nama") && (joined.includes("mapel") || joined.includes("mata pelajaran") || joined.includes("no"));
}
function isIgnorableTeacherLine(text) {
  const low = text.toLowerCase().trim();
  if (!low || low.length < 2) return true;
  if (/^\d+$/.test(low)) return true;
  if (/^(daftar|data|rekap|jadwal|smp|mts|tahun|semester|kurikulum|no\.?|nama\s*guru|mata\s*pelajaran|mapel)\b/i.test(low) && low.length < 55) {
    return true;
  }
  return false;
}
function parseTeacherRows(rows) {
  if (rows.length === 0) return [];
  let headerIdx = -1;
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    if (looksLikeTeacherHeader(rows[i])) {
      headerIdx = i;
      break;
    }
  }
  const colMap = {};
  if (headerIdx !== -1) {
    rows[headerIdx].forEach((rawCol, i) => {
      const col = rawCol.toLowerCase().trim();
      if (col.includes("nama") || col === "guru") colMap.nama = i;
      else if (col.includes("mapel") || col.includes("pelajaran") || col.includes("bidang") || col.includes("pengampu")) {
        colMap.subject = i;
      }
    });
  }
  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;
  const results = [];
  const seenNames = /* @__PURE__ */ new Set();
  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r].map((c) => c.trim());
    if (!row.some(Boolean)) continue;
    if (looksLikeTeacherHeader(row)) continue;
    let displayName = "";
    let subject = "";
    if (colMap.nama !== void 0) {
      displayName = row[colMap.nama] || "";
      if (colMap.subject !== void 0) subject = row[colMap.subject] || "";
    } else {
      const cells = row.length >= 2 && /^\d{1,3}\.?$/.test(row[0]) ? row.slice(1) : row;
      const nonIdCells = cells.filter((c) => !/^\d{8,20}$/.test(c.replace(/\s+/g, "")));
      displayName = nonIdCells[0] || "";
      subject = nonIdCells[1] || "";
    }
    displayName = displayName.replace(/^\d{1,3}[.)]\s+/, "").trim().slice(0, 80);
    subject = subject.trim().slice(0, 80);
    if (isIgnorableTeacherLine(displayName)) continue;
    const key = displayName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    results.push({ displayName, subject });
  }
  return results;
}
function parseTeacherLines(lines) {
  const results = [];
  const seenNames = /* @__PURE__ */ new Set();
  for (const rawLine of lines) {
    const cleaned = rawLine.replace(/^\d{1,3}[.)]\s+/, "").trim();
    if (isIgnorableTeacherLine(cleaned)) continue;
    let displayName = cleaned;
    let subject = "";
    if (cleaned.includes("|") || cleaned.includes(";") || cleaned.includes("	")) {
      const parts = cleaned.split(/\s*[|;\t]\s*/).map((p) => p.trim()).filter((p) => p && !/^\d{1,3}\.?$/.test(p) && !/^\d{8,20}$/.test(p.replace(/\s+/g, "")));
      displayName = parts[0] || "";
      subject = parts[1] || "";
    } else if (/\s+[-–—]\s+/.test(cleaned)) {
      const parts = cleaned.split(/\s+[-–—]\s+/);
      displayName = parts[0]?.trim() || "";
      subject = parts.slice(1).join(" - ").trim();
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
async function parseTeachersFromFile(buffer, filename) {
  const extracted = await extractTextAndTablesFromBuffer(buffer, filename);
  if (extracted.kind === "sheet") {
    for (const rows of extracted.sheets) {
      const parsed = parseTeacherRows(rows);
      if (parsed.length > 0) return parsed;
    }
    return [];
  }
  const fromTables = [];
  for (const tbl of extracted.tables) {
    fromTables.push(...parseTeacherRows(tbl));
  }
  if (fromTables.length > 0) {
    const dedup = /* @__PURE__ */ new Map();
    for (const t of fromTables) {
      const key = t.displayName.toLowerCase();
      if (!dedup.has(key)) dedup.set(key, t);
    }
    return Array.from(dedup.values());
  }
  return parseTeacherLines(extracted.lines);
}
async function buildExcelStudentTemplate() {
  const workbook = new ExcelJS2.Workbook();
  const sheet = workbook.addWorksheet("Template Data Siswa");
  sheet.columns = [
    { header: "NISN", key: "nisn", width: 16 },
    { header: "Nama Lengkap", key: "nama", width: 32 },
    { header: "Kelas", key: "kelas", width: 12 },
    { header: "Ruang", key: "ruang", width: 20 },
    { header: "JK (L/P)", key: "jk", width: 10 },
    { header: "Kode Unik (Opsional)", key: "kode", width: 22 }
  ];
  sheet.addRow({
    nisn: "0094812091",
    nama: "Dina Kartika Sari",
    kelas: "IX A",
    ruang: "Lab Komputer 1",
    jk: "P",
    kode: ""
  });
  sheet.addRow({
    nisn: "0094812092",
    nama: "Galih Prakoso",
    kelas: "IX B",
    ruang: "Lab Komputer 2",
    jk: "L",
    kode: ""
  });
  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}
async function buildExcelTeacherTemplate() {
  const workbook = new ExcelJS2.Workbook();
  const sheet = workbook.addWorksheet("Template Data Guru");
  sheet.columns = [
    { header: "Nama Guru", key: "nama", width: 34 },
    { header: "Mata Pelajaran", key: "mapel", width: 28 }
  ];
  sheet.addRow({
    nama: "Budi Santoso, S.Pd",
    mapel: "Matematika"
  });
  sheet.addRow({
    nama: "Siti Aminah, S.Pd",
    mapel: "Bahasa Indonesia"
  });
  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

// server.ts
dotenv.config();
var PORT = Number(process.env.PORT) || 3e3;
var upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024
    // 20 MB max (untuk dokumen Word bergambar)
  },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.split(".").pop()?.toLowerCase() ?? "";
    if (["docx", "doc", "pdf", "xlsx", "xls", "csv", "txt"].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Format file harus .docx, .doc, .pdf, .xlsx, .csv, atau .txt"));
    }
  }
});
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: (/* @__PURE__ */ new Date()).toISOString() });
  });
  app.get("/api/question-template", async (_req, res) => {
    try {
      const buf = await buildExcelQuestionTemplate();
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="template-soal-ujiansmp.xlsx"'
      );
      res.send(buf);
    } catch {
      res.status(500).json({ error: "Gagal membuat template Excel." });
    }
  });
  app.post("/api/parse-questions", (req, res) => {
    upload.single("file")(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg = uploadErr instanceof Error ? uploadErr.message : "Gagal mengunggah file soal.";
        res.status(400).json({ error: msg });
        return;
      }
      if (!req.file) {
        res.status(400).json({
          error: "Pilih file .docx, .pdf, .xlsx, atau .csv terlebih dahulu."
        });
        return;
      }
      try {
        const questions = await parseQuestionsFromFile(
          req.file.buffer,
          req.file.originalname
        );
        if (questions.length === 0) {
          res.status(400).json({
            error: "Tidak ada soal yang terdeteksi dari file tersebut. Pastikan format penomoran soal (1., 2., A., B., C., D.) atau kolom Excel sudah sesuai."
          });
          return;
        }
        res.json({ questions });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : "Gagal membaca isi file soal. Pastikan file tidak rusak atau terenkripsi."
        });
      }
    });
  });
  app.get("/api/roster-template", async (req, res) => {
    const kind = req.query.type === "teachers" ? "teachers" : "students";
    try {
      const buf = kind === "teachers" ? await buildExcelTeacherTemplate() : await buildExcelStudentTemplate();
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="template-${kind === "teachers" ? "guru" : "siswa"}-ujiansmp.xlsx"`
      );
      res.send(buf);
    } catch {
      res.status(500).json({ error: "Gagal membuat template Excel." });
    }
  });
  app.post("/api/parse-roster", (req, res) => {
    const kind = req.query.type === "teachers" ? "teachers" : "students";
    upload.single("file")(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg = uploadErr instanceof Error ? uploadErr.message : "Gagal mengunggah file.";
        res.status(400).json({ error: msg });
        return;
      }
      if (!req.file) {
        res.status(400).json({
          error: "Pilih file .xlsx, .docx, .pdf, atau .csv terlebih dahulu."
        });
        return;
      }
      try {
        if (kind === "teachers") {
          const teachers = await parseTeachersFromFile(
            req.file.buffer,
            req.file.originalname
          );
          if (teachers.length === 0) {
            res.status(400).json({
              error: "Tidak ada data guru yang terdeteksi. Pastikan berisi daftar nama guru (tabel Excel/Word, daftar bernomor, atau satu nama per baris)."
            });
            return;
          }
          res.json({ teachers });
          return;
        }
        const students = await parseStudentsFromFile(
          req.file.buffer,
          req.file.originalname
        );
        if (students.length === 0) {
          res.status(400).json({
            error: "Tidak ada data siswa yang terdeteksi. Pastikan setiap siswa memiliki NISN (6\u201315 digit angka) dan Nama."
          });
          return;
        }
        res.json({ students });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : "Gagal membaca isi file. Pastikan file tidak rusak atau terenkripsi."
        });
      }
    });
  });
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Portal Ujian SMP berjalan di http://0.0.0.0:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Gagal menjalankan server:", err);
  process.exit(1);
});
