import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import JSZip from 'jszip';
import { getDb } from '../db.js';
import { UPLOADS_DIR } from '../config.js';
import { requireAdmin, requireOwner } from '../middleware/auth.js';
import { deleteStoredFile, saveStoredFile } from '../storage.js';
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

export async function resolvePublicBaseUrl(req) {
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

async function normalizeFieldAssets(db, fields) {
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
        const rawExt = match[1].toLowerCase();
        const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
        const fileName = `sig-${crypto.randomUUID()}.${ext}`;
        const destPath = path.join(UPLOADS_DIR, fileName);
        await saveStoredFile(db, {
          folder: 'uploads',
          fileName,
          mimeType: `image/${rawExt}`,
          buffer: buf,
          diskPath: destPath,
        });
        out[cleanKey] = `/uploads/${fileName}`;
        continue;
      }
    }
    out[cleanKey] = v === undefined || v === null ? '' : String(v).slice(0, 1000);
  }
  return out;
}

async function issueSingleRecord({
  db,
  ownerId,
  keyRow,
  template,
  recipientName,
  issuerName,
  issueDate,
  fields,
  customId,
}) {
  const cleanRecipient = String(recipientName || '').trim().slice(0, 200);
  if (!cleanRecipient) {
    throw new Error('Recipient name is required');
  }
  const cleanDate = String(issueDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 32);
  const cleanIssuer = String(issuerName || '').trim().slice(0, 200);

  let id;
  const rawCustomId = String(customId || '').trim();
  if (rawCustomId) {
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(rawCustomId)) {
      throw new Error('Certificate number must be 4–64 characters (letters, numbers, - or _)');
    }
    const duplicate = await db.get('SELECT 1 AS x FROM certificates WHERE LOWER(id) = LOWER(?)', [
      rawCustomId,
    ]);
    if (duplicate) {
      throw new Error(`Certificate number "${rawCustomId}" already exists`);
    }
    id = rawCustomId;
  } else {
    id = generateCertificateId();
    while (await db.get('SELECT 1 AS x FROM certificates WHERE LOWER(id) = LOWER(?)', [id])) {
      id = generateCertificateId();
    }
  }

  const now = new Date().toISOString();
  const cleanFields = await normalizeFieldAssets(db, fields);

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

  await db.run(
    `INSERT INTO certificates (
      id, owner_id, template_id, template_name, recipient_name, issuer_name, issue_date,
      fields_json, payload_json, signature, token, kid, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    [
      id,
      ownerId,
      template.id,
      template.name,
      cleanRecipient,
      cleanIssuer,
      cleanDate,
      JSON.stringify(cleanFields),
      payloadJson,
      signature,
      token,
      keyRow.kid,
      now,
    ]
  );

  return db.get('SELECT * FROM certificates WHERE id = ?', [id]);
}

router.get('/stats', requireAdmin, async (req, res) => {
  const db = getDb();
  const uid = req.admin.sub;
  const templatesCount = Number(
    (await db.get('SELECT COUNT(*) AS c FROM templates WHERE owner_id = ?', [uid]))?.c || 0
  );
  const totalCerts = Number(
    (await db.get('SELECT COUNT(*) AS c FROM certificates WHERE owner_id = ?', [uid]))?.c || 0
  );
  const activeCerts = Number(
    (await db.get("SELECT COUNT(*) AS c FROM certificates WHERE owner_id = ? AND status = 'active'", [uid]))?.c || 0
  );
  const revokedCerts = Number(
    (await db.get("SELECT COUNT(*) AS c FROM certificates WHERE owner_id = ? AND status = 'revoked'", [uid]))?.c || 0
  );
  const verifications = Number(
    (
      await db.get(
        'SELECT COUNT(*) AS c FROM verification_logs vl INNER JOIN certificates c ON c.id = vl.certificate_id WHERE c.owner_id = ?',
        [uid]
      )
    )?.c || 0
  );
  const recentCerts = await db.all(
    `SELECT c.*, COALESCE(t.name, NULLIF(c.template_name, ''), 'Deleted Template') AS template_name
     FROM certificates c
     LEFT JOIN templates t ON t.id = c.template_id
     WHERE c.owner_id = ?
     ORDER BY c.created_at DESC
     LIMIT 8`,
    [uid]
  );

  res.json({
    templatesCount,
    totalCerts,
    activeCerts,
    revokedCerts,
    verifications,
    recentCerts: recentCerts.map((r) => serializeCertificate(r)),
  });
});

router.get('/logs', requireAdmin, async (req, res) => {
  const db = getDb();
  const logs = await db.all(
    `SELECT vl.*
     FROM verification_logs vl
     INNER JOIN certificates c ON c.id = vl.certificate_id
     WHERE c.owner_id = ?
     ORDER BY vl.checked_at DESC
     LIMIT 100`,
    [req.admin.sub]
  );
  res.json(logs);
});

router.get('/keys', requireAdmin, async (_req, res) => {
  const db = getDb();
  await ensureActiveSigningKey(db);
  const rows = await db.all('SELECT * FROM signing_keys ORDER BY created_at DESC');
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

router.post('/keys/rotate', requireOwner, async (_req, res) => {
  const db = getDb();
  const newKey = await rotateSigningKey(db);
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

router.get('/settings/public-url', requireAdmin, async (req, res) => {
  const db = getDb();
  const saved = await db.get("SELECT value FROM settings WHERE key = 'public_base_url'");
  res.json({
    configuredUrl: saved?.value || '',
    effectiveUrl: await resolveNetworkBaseUrl(req, db),
    detectedLanIp: getLanIp(),
  });
});

router.put('/settings/public-url', requireOwner, async (req, res) => {
  const db = getDb();
  const raw = String(req.body?.url || '').trim().replace(/\/+$/, '');
  if (!raw) {
    await db.run("DELETE FROM settings WHERE key = 'public_base_url'");
  } else {
    if (!/^https?:\/\//i.test(raw)) {
      return res.status(400).json({ error: 'URL must start with http:// or https://' });
    }
    await db.run(
      `INSERT INTO settings (key, value) VALUES ('public_base_url', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [raw]
    );
  }
  res.json({
    configuredUrl: raw,
    effectiveUrl: await resolveNetworkBaseUrl(req, db),
    detectedLanIp: getLanIp(),
  });
});

router.get('/', requireAdmin, async (req, res) => {
  const db = getDb();
  const search = String(req.query.q || '').trim();
  const status = String(req.query.status || 'all');
  const templateId = String(req.query.templateId || 'all');

  const conditions = ['c.owner_id = ?'];
  const params = [req.admin.sub];

  if (search) {
    conditions.push(
      '(LOWER(c.id) LIKE LOWER(?) OR LOWER(c.recipient_name) LIKE LOWER(?) OR LOWER(c.issuer_name) LIKE LOWER(?) OR LOWER(c.fields_json) LIKE LOWER(?))'
    );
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
  const rows = await db.all(
    `SELECT c.*, COALESCE(t.name, NULLIF(c.template_name, ''), 'Deleted Template') AS template_name
     FROM certificates c
     LEFT JOIN templates t ON t.id = c.template_id
     ${whereClause}
     ORDER BY c.created_at DESC
     LIMIT 500`,
    params
  );

  const baseUrl = await resolvePublicBaseUrl(req);
  res.json(rows.map((r) => serializeCertificate(r, baseUrl)));
});

router.post('/issue', requireAdmin, async (req, res) => {
  const db = getDb();
  const uid = req.admin.sub;
  const idemKey = String(req.get('Idempotency-Key') || '').trim().slice(0, 128);
  if (idemKey) {
    const existing = await db.get(
      'SELECT status_code, response_json FROM idempotency_keys WHERE key = ?',
      [`issue:${uid}:${idemKey}`]
    );
    if (existing) {
      return res.status(existing.status_code).json(JSON.parse(existing.response_json));
    }
  }

  const { templateId, recipientName, issuerName, issueDate, fields, certificateId } = req.body || {};
  const template = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', [
    templateId,
    uid,
  ]);
  if (!template) {
    return res.status(404).json({ error: 'Selected template not found' });
  }

  const keyRow = await ensureActiveSigningKey(db);
  const baseUrl = await resolvePublicBaseUrl(req);

  try {
    const body = await db.transaction(async (tx) => {
      const cert = await issueSingleRecord({
        db: tx,
        ownerId: uid,
        keyRow,
        template,
        recipientName,
        issuerName,
        issueDate,
        fields,
        customId: certificateId,
      });
      const result = serializeCertificate({ ...cert, template_name: template.name }, baseUrl);
      if (idemKey) {
        await tx.run(
          `INSERT INTO idempotency_keys (key, status_code, response_json, created_at)
           VALUES (?, 201, ?, ?)
           ON CONFLICT (key) DO UPDATE SET status_code = excluded.status_code, response_json = excluded.response_json`,
          [`issue:${uid}:${idemKey}`, JSON.stringify(result), new Date().toISOString()]
        );
      }
      return result;
    });
    res.status(201).json(body);
  } catch (err) {
    const status = /already exists/i.test(err.message || '') ? 409 : 400;
    res.status(status).json({ error: err.message || 'Failed to issue certificate' });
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

router.post('/bulk', requireAdmin, async (req, res) => {
  const db = getDb();
  const uid = req.admin.sub;
  const idemKey = String(req.get('Idempotency-Key') || '').trim().slice(0, 128);
  if (idemKey) {
    const existing = await db.get(
      'SELECT status_code, response_json FROM idempotency_keys WHERE key = ?',
      [`bulk:${uid}:${idemKey}`]
    );
    if (existing) {
      return res.status(existing.status_code).json(JSON.parse(existing.response_json));
    }
  }

  const { templateId, items, defaultIssueDate, defaultIssuerName } = req.body || {};
  const template = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', [
    templateId,
    uid,
  ]);
  if (!template) {
    return res.status(404).json({ error: 'Selected template not found' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'No certificate items provided' });
  }
  if (items.length > 2000) {
    return res.status(400).json({ error: 'Batch limit is 2000 certificates per request' });
  }

  const keyRow = await ensureActiveSigningKey(db);
  const baseUrl = await resolvePublicBaseUrl(req);

  try {
    const body = await db.transaction(async (tx) => {
      const issued = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const cert = await issueSingleRecord({
          db: tx,
          ownerId: uid,
          keyRow,
          template,
          recipientName: item.recipientName,
          issuerName: item.issuerName ?? defaultIssuerName ?? '',
          issueDate: item.issueDate || defaultIssueDate || new Date().toISOString().slice(0, 10),
          fields: item.fields || {},
          customId: item.certificateId,
        });
        issued.push(serializeCertificate({ ...cert, template_name: template.name }, baseUrl));
      }
      const result = { count: issued.length, certificates: issued };
      if (idemKey) {
        await tx.run(
          `INSERT INTO idempotency_keys (key, status_code, response_json, created_at)
           VALUES (?, 201, ?, ?)
           ON CONFLICT (key) DO UPDATE SET status_code = excluded.status_code, response_json = excluded.response_json`,
          [`bulk:${uid}:${idemKey}`, JSON.stringify(result), new Date().toISOString()]
        );
      }
      return result;
    });
    res.status(201).json(body);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Bulk issuance failed' });
  }
});

router.post('/bulk-zip', requireAdmin, async (req, res) => {
  const db = getDb();
  const { certificateIds } = req.body || {};
  if (!Array.isArray(certificateIds) || certificateIds.length === 0) {
    return res.status(400).json({ error: 'certificateIds array is required' });
  }

  const baseUrl = await resolvePublicBaseUrl(req);
  const zip = new JSZip();
  const manifestLines = ['certificate_id,recipient_name,issue_date,issuer_name,status,verification_url,signed_token'];

  for (const certId of certificateIds.slice(0, 200)) {
    const cert = await db.get('SELECT * FROM certificates WHERE id = ? AND owner_id = ?', [
      certId,
      req.admin.sub,
    ]);
    if (!cert) continue;
    const template = cert.template_id
      ? await db.get('SELECT * FROM templates WHERE id = ?', [cert.template_id])
      : null;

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
  const cert = await db.get('SELECT * FROM certificates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });

  const template = cert.template_id
    ? await db.get('SELECT * FROM templates WHERE id = ?', [cert.template_id])
    : null;

  const baseUrl = await resolvePublicBaseUrl(req);
  const verificationUrl = buildVerificationUrl(baseUrl, cert);
  const pdfBuf = await generateCertificatePdf({ template, certificate: cert, verificationUrl, db });

  const safeName = cert.recipient_name.replace(/[^a-z0-9_-]+/gi, '_') || cert.id;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${cert.id}.pdf"`);
  res.send(pdfBuf);
});

router.post('/:id/revoke', requireAdmin, async (req, res) => {
  const db = getDb();
  const cert = await db.get('SELECT * FROM certificates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });

  const reason = String(req.body?.reason || 'Revoked by administrator').trim();
  const now = new Date().toISOString();
  await db.run(
    "UPDATE certificates SET status = 'revoked', revoked_at = ?, revocation_reason = ? WHERE id = ? AND owner_id = ?",
    [now, reason, cert.id, req.admin.sub]
  );

  const updated = await db.get('SELECT * FROM certificates WHERE id = ?', [cert.id]);
  res.json(serializeCertificate(updated, await resolvePublicBaseUrl(req)));
});

router.post('/:id/reinstate', requireAdmin, async (req, res) => {
  const db = getDb();
  const cert = await db.get('SELECT * FROM certificates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });

  await db.run(
    "UPDATE certificates SET status = 'active', revoked_at = NULL, revocation_reason = NULL WHERE id = ? AND owner_id = ?",
    [cert.id, req.admin.sub]
  );

  const updated = await db.get('SELECT * FROM certificates WHERE id = ?', [cert.id]);
  res.json(serializeCertificate(updated, await resolvePublicBaseUrl(req)));
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const db = getDb();
  const cert = await db.get('SELECT * FROM certificates WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.admin.sub,
  ]);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });

  const fields = JSON.parse(cert.fields_json || '{}');
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM verification_logs WHERE certificate_id = ?', [cert.id]);
    await tx.run('DELETE FROM certificates WHERE id = ? AND owner_id = ?', [
      cert.id,
      req.admin.sub,
    ]);
  });

  // Clean up per-certificate drawn/uploaded signature files if no other record references them
  for (const val of Object.values(fields)) {
    if (typeof val === 'string' && val.startsWith('/uploads/sig-')) {
      const stillUsed = await db.get(
        'SELECT 1 AS x FROM certificates WHERE fields_json LIKE ? LIMIT 1',
        [`%${val}%`]
      );
      if (!stillUsed) {
        await deleteStoredFile(db, 'uploads', val);
      }
    }
  }

  res.json({ ok: true });
});

export default router;
