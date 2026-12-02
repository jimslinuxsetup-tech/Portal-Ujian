import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  buildExcelStudentTemplate,
  buildExcelTeacherTemplate,
} from '../server/rosterParser';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method && req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  const url = new URL(req.url || '/', 'http://localhost');
  const kind = url.searchParams.get('type') === 'teachers' ? 'teachers' : 'students';

  try {
    const buf =
      kind === 'teachers'
        ? await buildExcelTeacherTemplate()
        : await buildExcelStudentTemplate();
    res.statusCode = 200;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="template-${kind === 'teachers' ? 'guru' : 'siswa'}-ujiansmp.xlsx"`
    );
    res.end(buf);
  } catch {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Gagal membuat template Excel.' }));
  }
}
