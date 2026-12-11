import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import JSZip from 'jszip';
import { getDb } from '../db.js';
import { UPLOADS_DIR } from '../config.js';
import { requireAdmin } from '../middleware/auth.js';
import {
  ensureActiveSigningKey,
  generateCertificateId,
  rotateSigningKey,
  signCertificatePayload,
} from '../crypto.js';
import { generateCertificatePdf } from '../pdfRenderer.js';
import { getLanIp, resolvePublicBaseUrl as resolveNetworkBaseUrl } from '../network.js';

const router = express.Router();
const uploadCsv = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export function resolvePublicBaseUrl(req) {
  return resolveNetworkBaseUrl(req, getDb());
}

export function buildVerificationUrl(baseUrl, cert) {
  return `${baseUrl}/verify?token=${encodeURIComponent(cert.token)}`;
}

function serializeCertificate(row, baseUrl) {
  return {
    id: row.id,
    templateId: row.template_id,
    templateName: row.template_name || undefined,
    recipientName: row.recipient_name,
    issuerName: row.issuer_name,
    issueDate: row.issue_date,
    fields: JSON.parse(row.fields_json || '{}'),
    token: row.token,
    signature: row.signature,
    kid: row.kid,
    status: row.status,
    revokedAt: row.revoked_at,
    revocationReason: row.revocation_reason,
    createdAt: row.created_at,
    verificationUrl: baseUrl ? buildVerificationUrl(baseUrl, row) : undefined,
  };
}

function normalizeFieldAssets(fields) {
  if (!fields || typeof fields !== 'object') return {};
  const entries = Object.entries(fields).slice(0, 50);
  const out = {};
  for (const [k, v] of entries) {
    const cleanKey = String(k).slice(0, 100);
    if (typeof v === 'string' && v.startsWith('data:image/')) {
      const match = v.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
      if (match) {
        const buf = Buffer.from(match[2], 'base64');
        if (buf.length > 2 * 1024 * 1024) {
          throw new Error('Signature image exceeds 2MB limit');
        }
        const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
        const fileName = `sig-${crypto.randomUUID()}.${ext}`;
        const destPath = path.join(UPLOADS_DIR, fileName);
        fs.writeFileSync(destPath, buf);
        out[cleanKey] = `/uploads/${fileName}`;
        continue;
      }
    }
    out[cleanKey] = v === undefined || v === null ? '' : String(v).slice(0, 1000);
  }
  return out;
}

function issueSingleRecord({ db, keyRow, template, recipientName, issuerName, issueDate, fields }) {
  const cleanRecipient = String(recipientName || '').trim().slice(0, 200);
  if (!cleanRecipient) {
    throw new Error('Recipient name is required');
  }
  const cleanDate = String(issueDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 32);
  const cleanIssuer = String(issuerName || '').trim().slice(0, 200);

  let id = generateCertificateId(cleanDate);
  while (db.prepare('SELECT 1 FROM certificates WHERE id = ?').get(id)) {
    id = generateCertificateId(cleanDate);
  }

  const now = new Date().toISOString();
  const cleanFields = normalizeFieldAssets(fields);

  const payloadObj = {
    v: 1,
    id,
    tid: template.id,
    tname: template.name,
    rec: cleanRecipient,
    iss: cleanIssuer,
    iat: cleanDate,
    fields: cleanFields,
    ts: now,
  };

  const { payloadJson, signature, token } = signCertificatePayload(payloadObj, keyRow);

  db.prepare(`
    INSERT INTO certificates (
      id, template_id, recipient_name, issuer_name, issue_date,
      fields_json, payload_json, signature, token, kid, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `).run(
    id,
    template.id,
    cleanRecipient,
    cleanIssuer,
    cleanDate,
    JSON.stringify(cleanFields),
    payloadJson,
    signature,
    token,
    keyRow.kid,
    now
  );

  return db.prepare('SELECT * FROM certificates WHERE id = ?').get(id);
}

router.get('/stats', requireAdmin, (_req, res) => {
  const db = getDb();
  const templatesCount = db.prepare('SELECT COUNT(*) AS c FROM templates').get().c;
  const totalCerts = db.prepare('SELECT COUNT(*) AS c FROM certificates').get().c;
  const activeCerts = db.prepare("SELECT COUNT(*) AS c FROM certificates WHERE status = 'active'").get().c;
  const revokedCerts = db.prepare("SELECT COUNT(*) AS c FROM certificates WHERE status = 'revoked'").get().c;
  const verifications = db.prepare('SELECT COUNT(*) AS c FROM verification_logs').get().c;
  const recentCerts = db
    .prepare(`
      SELECT c.*, t.name AS template_name
      FROM certificates c
      LEFT JOIN templates t ON t.id = c.template_id
      ORDER BY c.created_at DESC
      LIMIT 8
    `)
    .all();

  res.json({
    templatesCount,
    totalCerts,
    activeCerts,
    revokedCerts,
    verifications,
    recentCerts: recentCerts.map((r) => serializeCertificate(r)),
  });
});

router.get('/logs', requireAdmin, (_req, res) => {
  const db = getDb();
  const logs = db
    .prepare('SELECT * FROM verification_logs ORDER BY checked_at DESC LIMIT 100')
    .all();
  res.json(logs);
});

router.get('/keys', requireAdmin, (_req, res) => {
  const db = getDb();
  ensureActiveSigningKey(db);
  const rows = db.prepare('SELECT * FROM signing_keys ORDER BY created_at DESC').all();
  res.json(
    rows.map((r) => ({
      kid: r.kid,
      algorithm: r.algorithm,
      publicKeyPem: r.public_key_pem,
      publicKeyJwk: JSON.parse(r.public_key_jwk),
      fingerprint: r.fingerprint,
      isActive: Boolean(r.is_active),
      createdAt: r.created_at,
    }))
  );
});

router.post('/keys/rotate', requireAdmin, (_req, res) => {
  const db = getDb();
  const newKey = rotateSigningKey(db);
  res.status(201).json({
    kid: newKey.kid,
    algorithm: newKey.algorithm,
    publicKeyPem: newKey.public_key_pem,
    publicKeyJwk: JSON.parse(newKey.public_key_jwk),
    fingerprint: newKey.fingerprint,
    isActive: true,
    createdAt: newKey.created_at,
  });
});

router.get('/settings/public-url', requireAdmin, (req, res) => {
  const db = getDb();
  const saved = db.prepare("SELECT value FROM settings WHERE key = 'public_base_url'").get();
  res.json({
    configuredUrl: saved?.value || '',
    effectiveUrl: resolveNetworkBaseUrl(req, db),
    detectedLanIp: getLanIp(),
  });
});

router.put('/settings/public-url', requireAdmin, (req, res) => {
  const db = getDb();
  const raw = String(req.body?.url || '').trim().replace(/\/+$/, '');
  if (!raw) {
    db.prepare("DELETE FROM settings WHERE key = 'public_base_url'").run();
  } else {
    if (!/^https?:\/\//i.test(raw)) {
      return res.status(400).json({ error: 'URL must start with http:// or https://' });
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('public_base_url', ?)").run(raw);
  }
  res.json({
    configuredUrl: raw,
    effectiveUrl: resolveNetworkBaseUrl(req, db),
    detectedLanIp: getLanIp(),
  });
});

router.get('/', requireAdmin, (req, res) => {
  const db = getDb();
  const search = String(req.query.q || '').trim();
  const status = String(req.query.status || 'all');
  const templateId = String(req.query.templateId || 'all');

  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('(c.id LIKE ? OR c.recipient_name LIKE ? OR c.issuer_name LIKE ? OR c.fields_json LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }
  if (status === 'active' || status === 'revoked') {
    conditions.push('c.status = ?');
    params.push(status);
  }
  if (templateId && templateId !== 'all') {
    conditions.push('c.template_id = ?');
    params.push(templateId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(`
      SELECT c.*, t.name AS template_name
      FROM certificates c
      LEFT JOIN templates t ON t.id = c.template_id
      ${whereClause}
      ORDER BY c.created_at DESC
      LIMIT 250
    `)
    .all(...params);

  const baseUrl = resolvePublicBaseUrl(req);
  res.json(rows.map((r) => serializeCertificate(r, baseUrl)));
});

router.post('/issue', requireAdmin, (req, res) => {
  const db = getDb();
  const idemKey = String(req.get('Idempotency-Key') || '').trim().slice(0, 128);
  if (idemKey) {
    const existing = db.prepare('SELECT status_code, response_json FROM idempotency_keys WHERE key = ?').get(`issue:${idemKey}`);
    if (existing) {
      return res.status(existing.status_code).json(JSON.parse(existing.response_json));
    }
  }

  const { templateId, recipientName, issuerName, issueDate, fields } = req.body || {};
  const template = db.prepare('SELECT * FROM templates WHERE id = ?').get(templateId);
  if (!template) {
    return res.status(404).json({ error: 'Selected template not found' });
  }

  const keyRow = ensureActiveSigningKey(db);
  db.exec('BEGIN');
  try {
    const cert = issueSingleRecord({
      db,
      keyRow,
      template,
      recipientName,
      issuerName,
      issueDate,
      fields,
    });
    const baseUrl = resolvePublicBaseUrl(req);
    const body = serializeCertificate({ ...cert, template_name: template.name }, baseUrl);
    if (idemKey) {
      db.prepare(
        'INSERT OR REPLACE INTO idempotency_keys (key, status_code, response_json, created_at) VALUES (?, 201, ?, ?)'
      ).run(`issue:${idemKey}`, JSON.stringify(body), new Date().toISOString());
    }
    db.exec('COMMIT');
    res.status(201).json(body);
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err.message || 'Failed to issue certificate' });
  }
});

router.post('/parse-csv', requireAdmin, uploadCsv.single('file'), (req, res) => {
  try {
    const csvText = req.file ? req.file.buffer.toString('utf8') : String(req.body?.csvText || '');
    if (!csvText.trim()) {
      return res.status(400).json({ error: 'CSV content is empty' });
    }
    const records = parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
    const headers = records.length > 0 ? Object.keys(records[0]) : [];
    res.json({ headers, rows: records });
  } catch (err) {
    res.status(400).json({ error: `CSV parse error: ${err.message}` });
  }
});

router.post('/bulk', requireAdmin, (req, res) => {
  const db = getDb();
  const idemKey = String(req.get('Idempotency-Key') || '').trim().slice(0, 128);
  if (idemKey) {
    const existing = db.prepare('SELECT status_code, response_json FROM idempotency_keys WHERE key = ?').get(`bulk:${idemKey}`);
    if (existing) {
      return res.status(existing.status_code).json(JSON.parse(existing.response_json));
    }
  }

  const { templateId, items, defaultIssueDate, defaultIssuerName } = req.body || {};
  const template = db.prepare('SELECT * FROM templates WHERE id = ?').get(templateId);
  if (!template) {
    return res.status(404).json({ error: 'Selected template not found' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'No certificate items provided' });
  }
  if (items.length > 500) {
    return res.status(400).json({ error: 'Batch limit is 500 certificates per request' });
  }

  const keyRow = ensureActiveSigningKey(db);
  const baseUrl = resolvePublicBaseUrl(req);
  const issued = [];

  db.exec('BEGIN');
  try {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const cert = issueSingleRecord({
        db,
        keyRow,
        template,
        recipientName: item.recipientName,
        issuerName: item.issuerName ?? defaultIssuerName ?? '',
        issueDate: item.issueDate || defaultIssueDate || new Date().toISOString().slice(0, 10),
        fields: item.fields || {},
      });
      issued.push(serializeCertificate({ ...cert, template_name: template.name }, baseUrl));
    }
    const body = { count: issued.length, certificates: issued };
    if (idemKey) {
      db.prepare(
        'INSERT OR REPLACE INTO idempotency_keys (key, status_code, response_json, created_at) VALUES (?, 201, ?, ?)'
      ).run(`bulk:${idemKey}`, JSON.stringify(body), new Date().toISOString());
    }
    db.exec('COMMIT');
    res.status(201).json(body);
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err.message || 'Bulk issuance failed' });
  }
});

router.post('/bulk-zip', requireAdmin, async (req, res) => {
  const db = getDb();
  const { certificateIds } = req.body || {};
  if (!Array.isArray(certificateIds) || certificateIds.length === 0) {
    return res.status(400).json({ error: 'certificateIds array is required' });
  }

  const baseUrl = resolvePublicBaseUrl(req);
  const zip = new JSZip();
  const manifestLines = ['certificate_id,recipient_name,issue_date,issuer_name,status,verification_url,signed_token'];

  for (const certId of certificateIds.slice(0, 200)) {
    const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(certId);
    if (!cert) continue;
    const template = db.prepare('SELECT * FROM templates WHERE id = ?').get(cert.template_id);
    if (!template) continue;

    const verificationUrl = buildVerificationUrl(baseUrl, cert);
    const pdfBuf = await generateCertificatePdf({ template, certificate: cert, verificationUrl, db });
    const safeName = cert.recipient_name.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 40) || 'recipient';
    zip.file(`${safeName}_${cert.id}.pdf`, pdfBuf);

    const escapeCsv = (val) => {
      const raw = String(val || '');
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    manifestLines.push(
      [
        cert.id,
        cert.recipient_name,
        cert.issue_date,
        cert.issuer_name,
        cert.status,
        verificationUrl,
        cert.token,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  zip.file('manifest.csv', manifestLines.join('\n'));
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="certificates-bundle-${Date.now()}.zip"`);
  res.send(zipBuf);
});

router.get('/:id/pdf', requireAdmin, async (req, res) => {
  const db = getDb();
  const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(req.params.id);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });

  const template = db.prepare('SELECT * FROM templates WHERE id = ?').get(cert.template_id);
  if (!template) return res.status(404).json({ error: 'Associated template not found' });

  const baseUrl = resolvePublicBaseUrl(req);
  const verificationUrl = buildVerificationUrl(baseUrl, cert);
  const pdfBuf = await generateCertificatePdf({ template, certificate: cert, verificationUrl, db });

  const safeName = cert.recipient_name.replace(/[^a-z0-9_-]+/gi, '_') || cert.id;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${cert.id}.pdf"`);
  res.send(pdfBuf);
});

router.post('/:id/revoke', requireAdmin, (req, res) => {
  const db = getDb();
  const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(req.params.id);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });

  const reason = String(req.body?.reason || 'Revoked by administrator').trim();
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE certificates SET status = 'revoked', revoked_at = ?, revocation_reason = ? WHERE id = ?"
  ).run(now, reason, cert.id);

  const updated = db.prepare('SELECT * FROM certificates WHERE id = ?').get(cert.id);
  res.json(serializeCertificate(updated, resolvePublicBaseUrl(req)));
});

router.post('/:id/reinstate', requireAdmin, (req, res) => {
  const db = getDb();
  const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(req.params.id);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });

  db.prepare(
    "UPDATE certificates SET status = 'active', revoked_at = NULL, revocation_reason = NULL WHERE id = ?"
  ).run(cert.id);

  const updated = db.prepare('SELECT * FROM certificates WHERE id = ?').get(cert.id);
  res.json(serializeCertificate(updated, resolvePublicBaseUrl(req)));
});

export default router;
