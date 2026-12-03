import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Request, Response } from 'express';
import multer from 'multer';
import {
  parseStudentsFromFile,
  parseTeachersFromFile,
} from '../server/rosterParser';

type MultipartRequest = IncomingMessage & {
  file?: Express.Multer.File;
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 4 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    if (['docx', 'doc', 'pdf', 'xlsx', 'xls', 'csv', 'txt'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Format file harus .xlsx, .docx, .doc, .pdf, .csv, atau .txt'));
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

  const url = new URL(req.url || '/', 'http://localhost');
  const kind = url.searchParams.get('type') === 'teachers' ? 'teachers' : 'students';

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
                : 'Gagal mengunggah file.';
            sendJson(res, 400, { error: msg });
            return;
          }

          if (!req.file) {
            sendJson(res, 400, {
              error: 'Pilih file .xlsx, .docx, .pdf, atau .csv terlebih dahulu.',
            });
            return;
          }

          if (kind === 'teachers') {
            const teachers = await parseTeachersFromFile(
              req.file.buffer,
              req.file.originalname
            );
            if (teachers.length === 0) {
              sendJson(res, 400, {
                error:
                  'Tidak ada data guru yang terdeteksi. Pastikan berisi daftar nama guru (tabel Excel/Word, daftar bernomor, atau satu nama per baris).',
              });
              return;
            }
            sendJson(res, 200, { teachers });
            return;
          }

          const students = await parseStudentsFromFile(
            req.file.buffer,
            req.file.originalname
          );
          if (students.length === 0) {
            sendJson(res, 400, {
              error:
                'Tidak ada data siswa yang terdeteksi. Pastikan setiap siswa memiliki NISN (6–15 digit angka) dan Nama.',
            });
            return;
          }
          sendJson(res, 200, { students });
        } catch (err) {
          sendJson(res, 400, {
            error:
              err instanceof Error
                ? err.message
                : 'Gagal membaca isi file. Pastikan file tidak rusak atau terenkripsi.',
          });
        } finally {
          resolve();
        }
      }
    );
  });
}
