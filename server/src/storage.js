import fs from 'node:fs';
import path from 'node:path';
import { FONTS_DIR, UPLOADS_DIR } from './config.js';

function resolveDir(folder) {
  return folder === 'fonts' ? FONTS_DIR : UPLOADS_DIR;
}

export async function saveStoredFile(db, { folder = 'uploads', fileName, mimeType, buffer, diskPath }) {
  const safeName = path.basename(fileName);
  const targetPath = diskPath || path.join(resolveDir(folder), safeName);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const buf = Buffer.isBuffer(buffer) ? buffer : fs.readFileSync(targetPath);
  if (!fs.existsSync(targetPath)) {
    fs.writeFileSync(targetPath, buf);
  }

  const key = `${folder}/${safeName}`;
  await db.run(
    `INSERT INTO stored_files (key, mime_type, data, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET mime_type = excluded.mime_type, data = excluded.data`,
    [key, mimeType || 'application/octet-stream', buf, new Date().toISOString()]
  );

  return targetPath;
}

export async function readStoredFile(db, folder, fileNameOrPath) {
  const raw = String(fileNameOrPath || '');
  if (!raw) return null;

  if (fs.existsSync(raw) && fs.statSync(raw).isFile()) {
    return {
      buffer: fs.readFileSync(raw),
      diskPath: raw,
      mimeType: null,
    };
  }

  const safeName = path.basename(raw);
  if (!safeName) return null;

  const diskPath = path.join(resolveDir(folder), safeName);
  if (fs.existsSync(diskPath)) {
    return {
      buffer: fs.readFileSync(diskPath),
      diskPath,
      mimeType: null,
    };
  }

  if (!db) return null;
  const key = `${folder}/${safeName}`;
  const row = await db.get('SELECT mime_type, data FROM stored_files WHERE key = ?', [key]);
  if (!row || !row.data) return null;

  const buffer = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
  fs.mkdirSync(path.dirname(diskPath), { recursive: true });
  fs.writeFileSync(diskPath, buffer);
  return {
    buffer,
    diskPath,
    mimeType: row.mime_type,
  };
}

export async function deleteStoredFile(db, folder, fileNameOrPath) {
  if (!fileNameOrPath) return;
  const safeName = path.basename(String(fileNameOrPath));
  const diskPath = path.join(resolveDir(folder), safeName);
  if (fs.existsSync(diskPath)) {
    fs.unlinkSync(diskPath);
  }
  await db.run('DELETE FROM stored_files WHERE key = ?', [`${folder}/${safeName}`]);
}
