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
function normalizeOptionKey(raw) {
  const clean = raw.trim().toUpperCase();
  if (clean.startsWith("A") || clean === "1") return 0;
  if (clean.startsWith("B") || clean === "2") return 1;
  if (clean.startsWith("C") || clean === "3") return 2;
  if (clean.startsWith("D") || clean === "4") return 3;
  return 0;
}
function parseLinesToQuestions(rawText) {
  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\u00A0/g, " ");
  const lines = normalized.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  const results = [];
  let current = null;
  const flushCurrent = () => {
    if (!current) return;
    const rawPrompt = current.promptLines.join(" ").trim();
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
        points: current.points ?? 20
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
        points: current.points ?? 10
      });
    }
    current = null;
  };
  const questionStartRe = /^(?:soal\s*(?:no\.?|nomor)?\s*)?(\d{1,3})\s*[.)]\s+(.+)$/i;
  const optionRe = /^\(?([A-Da-d])\s*[.)]\s+(.+)$/;
  const answerRe = /^(?:kunci(?:\s+jawaban)?|jawaban|rubrik)\s*[:=-]\s*(.+)$/i;
  const pointsRe = /^(?:bobot|poin|skor)\s*[:=-]\s*(\d+)/i;
  for (const line of lines) {
    const qMatch = line.match(questionStartRe);
    if (qMatch) {
      flushCurrent();
      let promptText = qMatch[2].trim();
      let explicitType = null;
      if (/^\[?\s*(?:esai|essay|uraian)\s*\]?/i.test(promptText)) {
        explicitType = "ESAI";
        promptText = promptText.replace(/^\[?\s*(?:esai|essay|uraian)\s*\]?\s*[:-]?\s*/i, "").trim();
      } else if (/^\[?\s*(?:pg|pilihan\s*ganda)\s*\]?/i.test(promptText)) {
        explicitType = "PG";
        promptText = promptText.replace(/^\[?\s*(?:pg|pilihan\s*ganda)\s*\]?\s*[:-]?\s*/i, "").trim();
      }
      current = {
        promptLines: [promptText],
        options: ["", "", "", ""],
        hasAnyOption: false,
        activeOptionIdx: null,
        answerRaw: "",
        explicitType,
        points: null
      };
      continue;
    }
    if (!current) {
      continue;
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
      if (idx !== -1) {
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
function parseSpreadsheetRows(rows) {
  if (rows.length === 0) return [];
  let startIdx = 0;
  const headerMap = {};
  const firstRowLower = rows[0].map((c) => c.toLowerCase().trim());
  const hasHeader = firstRowLower.some(
    (c) => c.includes("pertanyaan") || c.includes("soal") || c.includes("question") || c.includes("jenis") || c.includes("opsi")
  );
  if (hasHeader) {
    startIdx = 1;
    firstRowLower.forEach((col, i) => {
      if (col.includes("jenis") || col.includes("tipe") || col === "type") headerMap.type = i;
      else if (col.includes("pertanyaan") || col.includes("soal") || col.includes("question"))
        headerMap.prompt = i;
      else if (col === "a" || col.includes("opsi a") || col.includes("pilihan a"))
        headerMap.optA = i;
      else if (col === "b" || col.includes("opsi b") || col.includes("pilihan b"))
        headerMap.optB = i;
      else if (col === "c" || col.includes("opsi c") || col.includes("pilihan c"))
        headerMap.optC = i;
      else if (col === "d" || col.includes("opsi d") || col.includes("pilihan d"))
        headerMap.optD = i;
      else if (col.includes("kunci") || col.includes("jawaban") || col.includes("answer") || col.includes("rubrik"))
        headerMap.answer = i;
      else if (col.includes("bobot") || col.includes("poin") || col.includes("skor"))
        headerMap.points = i;
    });
  }
  const parsed = [];
  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;
    const rawType = (headerMap.type !== void 0 ? row[headerMap.type] : row[0]) || "";
    const prompt = (headerMap.prompt !== void 0 ? row[headerMap.prompt] : row[1]) || "";
    const optA = (headerMap.optA !== void 0 ? row[headerMap.optA] : row[2]) || "";
    const optB = (headerMap.optB !== void 0 ? row[headerMap.optB] : row[3]) || "";
    const optC = (headerMap.optC !== void 0 ? row[headerMap.optC] : row[4]) || "";
    const optD = (headerMap.optD !== void 0 ? row[headerMap.optD] : row[5]) || "";
    const answer = (headerMap.answer !== void 0 ? row[headerMap.answer] : row[6]) || "";
    const rawPts = (headerMap.points !== void 0 ? row[headerMap.points] : row[7]) || "";
    const finalPrompt = headerMap.prompt !== void 0 ? prompt : rawType.length > 15 && !/^(pg|pilihan|esai|essay|uraian)/i.test(rawType) ? rawType : prompt;
    if (!finalPrompt.trim()) continue;
    const cleanTypeUpper = rawType.trim().toUpperCase();
    const hasOptions = Boolean(optA.trim() || optB.trim() || optC.trim() || optD.trim());
    const isEssay = cleanTypeUpper.includes("ESAI") || cleanTypeUpper.includes("ESSAY") || cleanTypeUpper.includes("URAIAN") || !hasOptions && !cleanTypeUpper.includes("PG");
    const numericPts = Number(rawPts);
    const points = Number.isFinite(numericPts) && numericPts >= 1 && numericPts <= 100 ? Math.round(numericPts) : isEssay ? 20 : 10;
    if (isEssay) {
      parsed.push({
        type: "ESAI",
        prompt: finalPrompt.trim(),
        options: ["", "", "", ""],
        correctIndex: 0,
        essayRubric: answer.trim(),
        points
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
        points
      });
    }
  }
  return parsed;
}
async function parseQuestionsFromFile(buffer, filename) {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "docx") {
    const { value } = await mammoth.extractRawText({ buffer });
    return parseLinesToQuestions(value);
  }
  if (ext === "pdf") {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join("\n") : result.text;
    return parseLinesToQuestions(text || "");
  }
  if (ext === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];
    const rows = [];
    sheet.eachRow((row) => {
      const vals = row.values.slice(1).map(cellToString);
      rows.push(vals);
    });
    return parseSpreadsheetRows(rows);
  }
  if (ext === "csv") {
    const text = buffer.toString("utf8");
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rows = lines.map((line) => {
      const cols = [];
      let cur = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if ((ch === "," || ch === ";") && !inQuotes) {
          cols.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      cols.push(cur.trim());
      return cols;
    });
    return parseSpreadsheetRows(rows);
  }
  throw new Error("Format file tidak didukung. Gunakan file .docx, .pdf, .xlsx, atau .csv.");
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
    { header: "Bobot", key: "bobot", width: 10 }
  ];
  sheet.addRow({
    jenis: "PG",
    pertanyaan: "Hasil dari 2x + 5 = 15. Nilai x yang memenuhi adalah ....",
    a: "3",
    b: "5",
    c: "7",
    d: "10",
    kunci: "B",
    bobot: 10
  });
  sheet.addRow({
    jenis: "ESAI",
    pertanyaan: "Jelaskan secara singkat 3 faktor yang memengaruhi laju fotosintesis pada tumbuhan!",
    a: "",
    b: "",
    c: "",
    d: "",
    kunci: "Intensitas cahaya, konsentrasi CO2, suhu, dan ketersediaan air.",
    bobot: 20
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
    fileSize: 10 * 1024 * 1024
    // 10 MB max
  },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.split(".").pop()?.toLowerCase() ?? "";
    if (["docx", "pdf", "xlsx", "csv"].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Format file harus .docx, .pdf, .xlsx, atau .csv"));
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
