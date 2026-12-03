import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Request, Response } from 'express';
import multer from 'multer';
import { parseQuestionsFromFile } from '../server/questionParser';

type MultipartRequest = IncomingMessage & {
  file?: Express.Multer.File;
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 4 * 1024 * 1024, // 4 MB aman di bawah limit payload Vercel Serverless (4.5 MB)
  },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    if (['docx', 'doc', 'pdf', 'xlsx', 'xls', 'csv', 'txt'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Format file harus .docx, .doc, .pdf, .xlsx, .csv, atau .txt'));
    }
  },
});

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export default async function handler(
  req: MultipartRequest,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  await new Promise<void>((resolve) => {
    upload.single('file')(
      req as unknown as Request,
      res as unknown as Response,
      async (uploadErr: unknown) => {
        try {
          if (uploadErr) {
            const msg =
              uploadErr instanceof Error
                ? uploadErr.message
                : 'Gagal mengunggah file soal.';
            sendJson(res, 400, { error: msg });
            return;
          }

          if (!req.file) {
            sendJson(res, 400, {
              error: 'Pilih file .docx, .pdf, .xlsx, atau .csv terlebih dahulu.',
            });
            return;
          }

          const questions = await parseQuestionsFromFile(
            req.file.buffer,
            req.file.originalname
          );
          if (questions.length === 0) {
            sendJson(res, 400, {
              error:
                'Tidak ada soal yang terdeteksi dari file tersebut. Pastikan format penomoran soal (1., 2., A., B., C., D.) atau kolom Excel sudah sesuai.',
            });
            return;
          }

          sendJson(res, 200, { questions });
        } catch (err) {
          sendJson(res, 400, {
            error:
              err instanceof Error
                ? err.message
                : 'Gagal membaca isi file soal. Pastikan file tidak rusak atau terenkripsi.',
          });
        } finally {
          resolve();
        }
      }
    );
  });
}
