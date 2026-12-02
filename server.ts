import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  buildExcelQuestionTemplate,
  parseQuestionsFromFile,
} from './server/questionParser.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB max (untuk dokumen Word bergambar)
  },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    if (['docx', 'doc', 'pdf', 'xlsx', 'csv'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Format file harus .docx, .doc, .pdf, .xlsx, atau .csv'));
    }
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Download Excel Template for Question Import
  app.get('/api/question-template', async (_req: Request, res: Response) => {
    try {
      const buf = await buildExcelQuestionTemplate();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="template-soal-ujiansmp.xlsx"'
      );
      res.send(buf);
    } catch {
      res.status(500).json({ error: 'Gagal membuat template Excel.' });
    }
  });

  // Stateless DOCX / PDF / XLSX / CSV Question Parser for Teacher Import Preview
  app.post('/api/parse-questions', (req: Request, res: Response) => {
    upload.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof Error ? uploadErr.message : 'Gagal mengunggah file soal.';
        res.status(400).json({ error: msg });
        return;
      }
      if (!req.file) {
        res.status(400).json({
          error: 'Pilih file .docx, .pdf, .xlsx, atau .csv terlebih dahulu.',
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
            error:
              'Tidak ada soal yang terdeteksi dari file tersebut. Pastikan format penomoran soal (1., 2., A., B., C., D.) atau kolom Excel sudah sesuai.',
          });
          return;
        }
        res.json({ questions });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal membaca isi file soal. Pastikan file tidak rusak atau terenkripsi.',
        });
      }
    });
  });

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portal Ujian SMP berjalan di http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
