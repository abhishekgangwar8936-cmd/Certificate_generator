import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db.js';
import { FONTS_DIR, UPLOADS_DIR } from '../config.js';
import { requireAdmin } from '../middleware/auth.js';

const router = express.Router();

const ALLOWED_TEMPLATE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.bin';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
});

const fontStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, FONTS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadFont = multer({
  storage: fontStorage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!['.ttf', '.otf'].includes(ext)) {
      return cb(new Error('Only .ttf and .otf font files are supported'));
    }
    cb(null, true);
  },
});

function serializeTemplate(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileUrl: `/uploads/${path.basename(row.file_path)}`,
    renderImageUrl: row.render_image_path ? `/uploads/${path.basename(row.render_image_path)}` : null,
    width: Number(row.width),
    height: Number(row.height),
    fields: JSON.parse(row.fields_json || '[]'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get('/fonts', requireAdmin, (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT id, name, file_name, file_path, created_at FROM custom_fonts ORDER BY created_at DESC').all();
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      fileName: r.file_name,
      url: `/fonts/${path.basename(r.file_path)}`,
      createdAt: r.created_at,
    }))
  );
});

router.post('/fonts', requireAdmin, uploadFont.single('font'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Font file (.ttf or .otf) is required' });
  }
  const db = getDb();
  const id = `font-${crypto.randomUUID().slice(0, 8)}`;
  const name = String(req.body?.name || path.basename(req.file.originalname, path.extname(req.file.originalname))).trim();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO custom_fonts (id, name, file_name, file_path, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, name, req.file.originalname, req.file.path, now);

  res.status(201).json({
    id,
    name,
    fileName: req.file.originalname,
    url: `/fonts/${path.basename(req.file.path)}`,
    createdAt: now,
  });
});

router.post('/assets', requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Image file is required' });
  }
  const allowed = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
  if (!allowed.has(req.file.mimetype)) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: 'Upload a PNG, JPG, or WebP signature image' });
  }
  res.status(201).json({
    url: `/uploads/${path.basename(req.file.path)}`,
    fileName: req.file.originalname,
  });
});

router.get('/', requireAdmin, (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT t.*, (SELECT COUNT(*) FROM certificates c WHERE c.template_id = t.id) AS certificate_count
    FROM templates t
    ORDER BY t.updated_at DESC
  `).all();

  res.json(
    rows.map((r) => ({
      ...serializeTemplate(r),
      certificateCount: Number(r.certificate_count || 0),
    }))
  );
});

router.get('/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Template not found' });
  res.json(serializeTemplate(row));
});

router.post(
  '/',
  requireAdmin,
  upload.fields([
    { name: 'templateFile', maxCount: 1 },
    { name: 'renderImage', maxCount: 1 },
  ]),
  (req, res) => {
    const mainFile = req.files?.templateFile?.[0];
    if (!mainFile) {
      return res.status(400).json({ error: 'Template file is required' });
    }
    if (!ALLOWED_TEMPLATE_MIMES.has(mainFile.mimetype)) {
      fs.unlinkSync(mainFile.path);
      return res.status(400).json({
        error: `Unsupported file type (${mainFile.mimetype}). Upload PNG, JPG, WebP, SVG, or PDF.`,
      });
    }

    const db = getDb();
    const id = `tpl-${crypto.randomUUID().slice(0, 8)}`;
    const name = String(req.body?.name || mainFile.originalname).trim();
    const description = String(req.body?.description || '').trim();
    const width = Number(req.body?.width || 1200);
    const height = Number(req.body?.height || 850);
    let fields = [];
    try {
      fields = req.body?.fields ? JSON.parse(req.body.fields) : [];
    } catch {
      fields = [];
    }

    const renderImg = req.files?.renderImage?.[0] || null;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO templates (
        id, name, description, file_name, mime_type, file_path, render_image_path,
        width, height, fields_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      name,
      description,
      mainFile.originalname,
      mainFile.mimetype,
      mainFile.path,
      renderImg ? renderImg.path : null,
      width,
      height,
      JSON.stringify(fields),
      now,
      now
    );

    const created = db.prepare('SELECT * FROM templates WHERE id = ?').get(id);
    res.status(201).json(serializeTemplate(created));
  }
);

router.put(
  '/:id',
  requireAdmin,
  upload.fields([
    { name: 'templateFile', maxCount: 1 },
    { name: 'renderImage', maxCount: 1 },
  ]),
  (req, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Template not found' });

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const description =
      req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
    const width = req.body?.width ? Number(req.body.width) : existing.width;
    const height = req.body?.height ? Number(req.body.height) : existing.height;

    let fieldsJson = existing.fields_json;
    if (req.body?.fields !== undefined) {
      const parsed = typeof req.body.fields === 'string' ? JSON.parse(req.body.fields) : req.body.fields;
      fieldsJson = JSON.stringify(parsed);
    }

    let fileName = existing.file_name;
    let mimeType = existing.mime_type;
    let filePath = existing.file_path;
    let renderImagePath = existing.render_image_path;

    const newMainFile = req.files?.templateFile?.[0];
    if (newMainFile) {
      if (!ALLOWED_TEMPLATE_MIMES.has(newMainFile.mimetype)) {
        fs.unlinkSync(newMainFile.path);
        return res.status(400).json({ error: 'Unsupported template file type' });
      }
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      fileName = newMainFile.originalname;
      mimeType = newMainFile.mimetype;
      filePath = newMainFile.path;
    }

    const newRenderImg = req.files?.renderImage?.[0];
    if (newRenderImg) {
      if (renderImagePath && fs.existsSync(renderImagePath)) fs.unlinkSync(renderImagePath);
      renderImagePath = newRenderImg.path;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE templates
      SET name = ?, description = ?, file_name = ?, mime_type = ?, file_path = ?,
          render_image_path = ?, width = ?, height = ?, fields_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name,
      description,
      fileName,
      mimeType,
      filePath,
      renderImagePath,
      width,
      height,
      fieldsJson,
      now,
      existing.id
    );

    const updated = db.prepare('SELECT * FROM templates WHERE id = ?').get(existing.id);
    res.json(serializeTemplate(updated));
  }
);

router.delete('/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Template not found' });

  const certCount = db.prepare('SELECT COUNT(*) AS cnt FROM certificates WHERE template_id = ?').get(existing.id);
  if (certCount.cnt > 0) {
    return res.status(409).json({
      error: `Cannot delete template because ${certCount.cnt} issued certificate(s) reference it.`,
    });
  }

  db.prepare('DELETE FROM templates WHERE id = ?').run(existing.id);
  if (existing.file_path && fs.existsSync(existing.file_path)) fs.unlinkSync(existing.file_path);
  if (existing.render_image_path && fs.existsSync(existing.render_image_path)) {
    fs.unlinkSync(existing.render_image_path);
  }
  res.json({ ok: true });
});

export default router;
