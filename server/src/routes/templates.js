import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db.js';
import { FONTS_DIR, UPLOADS_DIR } from '../config.js';
import { requireAdmin } from '../middleware/auth.js';
import { deleteStoredFile, readStoredFile, saveStoredFile } from '../storage.js';
import { generateAiCertificateTemplate } from '../aiTemplate.js';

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
    sharedBy: row.shared_by || '',
    isShared: Boolean(row.is_shared),
    shareToken: row.is_shared ? row.share_token || null : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get('/fonts', requireAdmin, async (req, res) => {
  const db = getDb();
  const rows = await db.all(
    'SELECT id, name, file_name, file_path, created_at FROM custom_fonts WHERE owner_id = ? ORDER BY created_at DESC',
    [req.admin.sub]
  );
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

router.post('/fonts', requireAdmin, uploadFont.single('font'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Font file (.ttf or .otf) is required' });
  }
  const db = getDb();
  const id = `font-${crypto.randomUUID().slice(0, 8)}`;
  const name = String(
    req.body?.name || path.basename(req.file.originalname, path.extname(req.file.originalname))
  ).trim();
  const now = new Date().toISOString();

  await saveStoredFile(db, {
    folder: 'fonts',
    fileName: path.basename(req.file.path),
    mimeType: req.file.mimetype || 'font/ttf',
    diskPath: req.file.path,
  });

  await db.run(
    'INSERT INTO custom_fonts (id, owner_id, name, file_name, file_path, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, req.admin.sub, name, req.file.originalname, req.file.path, now]
  );

  res.status(201).json({
    id,
    name,
    fileName: req.file.originalname,
    url: `/fonts/${path.basename(req.file.path)}`,
    createdAt: now,
  });
});

router.post('/assets', requireAdmin, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Image file is required' });
  }
  const allowed = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
  if (!allowed.has(req.file.mimetype)) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: 'Upload a PNG, JPG, or WebP signature image' });
  }
  const db = getDb();
  await saveStoredFile(db, {
    folder: 'uploads',
    fileName: path.basename(req.file.path),
    mimeType: req.file.mimetype,
    diskPath: req.file.path,
  });
  res.status(201).json({
    url: `/uploads/${path.basename(req.file.path)}`,
    fileName: req.file.originalname,
  });
});

router.get('/', requireAdmin, async (req, res) => {
  const db = getDb();
  const rows = await db.all(
    `SELECT t.*, (SELECT COUNT(*) FROM certificates c WHERE c.template_id = t.id AND c.owner_id = ?) AS certificate_count
     FROM templates t
     WHERE t.owner_id = ?
     ORDER BY t.updated_at DESC`,
    [req.admin.sub, req.admin.sub]
  );

  res.json(
    rows.map((r) => ({
      ...serializeTemplate(r),
      certificateCount: Number(r.certificate_count || 0),
    }))
  );
});

router.get('/:id', requireAdmin, async (req, res) => {
  const db = getDb();
  const row = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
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
  async (req, res) => {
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

    await saveStoredFile(db, {
      folder: 'uploads',
      fileName: path.basename(mainFile.path),
      mimeType: mainFile.mimetype,
      diskPath: mainFile.path,
    });

    const renderImg = req.files?.renderImage?.[0] || null;
    if (renderImg) {
      await saveStoredFile(db, {
        folder: 'uploads',
        fileName: path.basename(renderImg.path),
        mimeType: renderImg.mimetype || 'image/png',
        diskPath: renderImg.path,
      });
    }

    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO templates (
        id, owner_id, name, description, file_name, mime_type, file_path, render_image_path,
        width, height, fields_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.admin.sub,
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
        now,
      ]
    );

    const created = await db.get('SELECT * FROM templates WHERE id = ?', [id]);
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
  async (req, res) => {
    const db = getDb();
    const existing = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', [
      req.params.id,
      req.admin.sub,
    ]);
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
      await deleteStoredFile(db, 'uploads', filePath);
      await saveStoredFile(db, {
        folder: 'uploads',
        fileName: path.basename(newMainFile.path),
        mimeType: newMainFile.mimetype,
        diskPath: newMainFile.path,
      });
      fileName = newMainFile.originalname;
      mimeType = newMainFile.mimetype;
      filePath = newMainFile.path;
    }

    const newRenderImg = req.files?.renderImage?.[0];
    if (newRenderImg) {
      await deleteStoredFile(db, 'uploads', renderImagePath);
      await saveStoredFile(db, {
        folder: 'uploads',
        fileName: path.basename(newRenderImg.path),
        mimeType: newRenderImg.mimetype || 'image/png',
        diskPath: newRenderImg.path,
      });
      renderImagePath = newRenderImg.path;
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE templates
       SET name = ?, description = ?, file_name = ?, mime_type = ?, file_path = ?,
           render_image_path = ?, width = ?, height = ?, fields_json = ?, updated_at = ?
       WHERE id = ?`,
      [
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
        existing.id,
      ]
    );

    const updated = await db.get('SELECT * FROM templates WHERE id = ?', [existing.id]);
    res.json(serializeTemplate(updated));
  }
);

router.delete('/:id', requireAdmin, async (req, res) => {
  const db = getDb();
  const existing = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!existing) return res.status(404).json({ error: 'Template not found' });

  await db.transaction(async (tx) => {
    // Preserve template name on previously issued certificates before detaching template
    await tx.run(
      'UPDATE certificates SET template_name = ?, template_id = NULL WHERE template_id = ? AND owner_id = ?',
      [existing.name, existing.id, req.admin.sub]
    );
    await tx.run('DELETE FROM templates WHERE id = ? AND owner_id = ?', [
      existing.id,
      req.admin.sub,
    ]);
  });

  await deleteStoredFile(db, 'uploads', existing.file_path);
  await deleteStoredFile(db, 'uploads', existing.render_image_path);
  res.json({ ok: true });
});

router.post('/ai-generate', requireAdmin, async (req, res) => {
  try {
    const { prompt, orientation } = req.body || {};
    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({ error: 'Please describe the template you want AI to design' });
    }
    const result = await generateAiCertificateTemplate({
      prompt: String(prompt).trim(),
      orientation: orientation === 'portrait' ? 'portrait' : 'landscape',
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'AI template generation failed' });
  }
});

router.get('/admins', requireAdmin, async (req, res) => {
  const db = getDb();
  const rows = await db.all(
    "SELECT id, username, role FROM admins WHERE status = 'active' AND id != ? ORDER BY username ASC",
    [req.admin.sub]
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      username: r.username,
      role: r.role || 'admin',
    }))
  );
});

router.post('/:id/share-direct', requireAdmin, async (req, res) => {
  const db = getDb();
  const source = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!source) return res.status(404).json({ error: 'Template not found' });

  const rawIds = Array.isArray(req.body?.targetAdminIds) ? req.body.targetAdminIds : [];
  const targetIds = [...new Set(rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0 && n !== req.admin.sub))];
  if (targetIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one admin to share with' });
  }

  const storedMain = await readStoredFile(db, 'uploads', source.file_path);
  if (!storedMain) {
    return res.status(404).json({ error: 'Template file is missing' });
  }
  const storedRender = source.render_image_path
    ? await readStoredFile(db, 'uploads', source.render_image_path)
    : null;

  const sender = await db.get('SELECT username FROM admins WHERE id = ?', [req.admin.sub]);
  const senderName = sender?.username || req.admin.username || 'Admin';

  const ext = path.extname(source.file_name || source.file_path || '') || '.png';
  const renderExt = source.render_image_path ? path.extname(source.render_image_path) || '.png' : '.png';

  const recipients = [];
  for (const targetId of targetIds) {
    const targetAdmin = await db.get(
      "SELECT id, username FROM admins WHERE id = ? AND status = 'active'",
      [targetId]
    );
    if (!targetAdmin) continue;

    const newMainName = `${crypto.randomUUID()}${ext}`;
    const newFilePath = await saveStoredFile(db, {
      folder: 'uploads',
      fileName: newMainName,
      mimeType: source.mime_type,
      buffer: storedMain.buffer,
    });

    let newRenderImagePath = null;
    if (storedRender) {
      const newRenderName = `${crypto.randomUUID()}${renderExt}`;
      newRenderImagePath = await saveStoredFile(db, {
        folder: 'uploads',
        fileName: newRenderName,
        mimeType: 'image/png',
        buffer: storedRender.buffer,
      });
    }

    const newId = `tpl-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO templates (
        id, owner_id, name, description, file_name, mime_type, file_path, render_image_path,
        width, height, fields_json, shared_by, is_shared, share_token, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      [
        newId,
        targetAdmin.id,
        source.name,
        source.description || '',
        source.file_name,
        source.mime_type,
        newFilePath,
        newRenderImagePath,
        source.width,
        source.height,
        source.fields_json || '[]',
        senderName,
        now,
        now,
      ]
    );
    recipients.push(targetAdmin.username);
  }

  if (recipients.length === 0) {
    return res.status(404).json({ error: 'No valid active admin recipients found' });
  }

  res.status(201).json({ ok: true, count: recipients.length, recipients });
});

router.post('/:id/share', requireAdmin, async (req, res) => {
  const db = getDb();
  const existing = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!existing) return res.status(404).json({ error: 'Template not found' });

  const shareToken = existing.share_token || crypto.randomBytes(12).toString('base64url');
  await db.run(
    'UPDATE templates SET is_shared = 1, share_token = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
    [shareToken, new Date().toISOString(), existing.id, req.admin.sub]
  );
  res.json({ isShared: true, shareToken });
});

router.delete('/:id/share', requireAdmin, async (req, res) => {
  const db = getDb();
  const existing = await db.get('SELECT id FROM templates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!existing) return res.status(404).json({ error: 'Template not found' });

  await db.run(
    'UPDATE templates SET is_shared = 0, share_token = NULL, updated_at = ? WHERE id = ? AND owner_id = ?',
    [new Date().toISOString(), existing.id, req.admin.sub]
  );
  res.json({ isShared: false, shareToken: null });
});

router.get('/shared/:token', requireAdmin, async (req, res) => {
  const db = getDb();
  const token = String(req.params.token || '').trim();
  const row = await db.get(
    `SELECT t.*, a.username AS shared_by
     FROM templates t
     LEFT JOIN admins a ON a.id = t.owner_id
     WHERE t.share_token = ? AND t.is_shared = 1`,
    [token]
  );
  if (!row) {
    return res.status(404).json({ error: 'Shared template link is invalid or has been disabled' });
  }
  res.json({
    ...serializeTemplate(row),
    sharedBy: row.shared_by || 'Certify Admin',
  });
});

router.post('/shared/:token/import', requireAdmin, async (req, res) => {
  const db = getDb();
  const token = String(req.params.token || '').trim();
  const source = await db.get('SELECT * FROM templates WHERE share_token = ? AND is_shared = 1', [
    token,
  ]);
  if (!source) {
    return res.status(404).json({ error: 'Shared template link is invalid or has been disabled' });
  }

  const storedMain = await readStoredFile(db, 'uploads', source.file_path);
  if (!storedMain) {
    return res.status(404).json({ error: 'Shared template file is missing' });
  }

  const ext = path.extname(source.file_name || source.file_path || '') || '.png';
  const newMainName = `${crypto.randomUUID()}${ext}`;
  const newFilePath = await saveStoredFile(db, {
    folder: 'uploads',
    fileName: newMainName,
    mimeType: source.mime_type,
    buffer: storedMain.buffer,
  });

  let newRenderImagePath = null;
  if (source.render_image_path) {
    const storedRender = await readStoredFile(db, 'uploads', source.render_image_path);
    if (storedRender) {
      const renderExt = path.extname(source.render_image_path) || '.png';
      const newRenderName = `${crypto.randomUUID()}${renderExt}`;
      newRenderImagePath = await saveStoredFile(db, {
        folder: 'uploads',
        fileName: newRenderName,
        mimeType: 'image/png',
        buffer: storedRender.buffer,
      });
    }
  }

  const newId = `tpl-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO templates (
      id, owner_id, name, description, file_name, mime_type, file_path, render_image_path,
      width, height, fields_json, is_shared, share_token, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
    [
      newId,
      req.admin.sub,
      source.name,
      source.description || '',
      source.file_name,
      source.mime_type,
      newFilePath,
      newRenderImagePath,
      source.width,
      source.height,
      source.fields_json || '[]',
      now,
      now,
    ]
  );

  const created = await db.get('SELECT * FROM templates WHERE id = ?', [newId]);
  res.status(201).json(serializeTemplate(created));
});

export default router;
