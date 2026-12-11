import express from 'express';
import { getDb } from '../db.js';
import { ensureActiveSigningKey, verifySignedToken } from '../crypto.js';
import { generateCertificatePdf } from '../pdfRenderer.js';
import { buildVerificationUrl, resolvePublicBaseUrl } from './certificates.js';

const router = express.Router();

router.get('/keys', (_req, res) => {
  const db = getDb();
  ensureActiveSigningKey(db);
  const rows = db
    .prepare('SELECT kid, algorithm, public_key_pem, public_key_jwk, fingerprint, is_active, created_at FROM signing_keys ORDER BY created_at DESC')
    .all();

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

router.get('/verify', (req, res) => {
  const db = getDb();
  const rawId = String(req.query.id || '').trim();
  const rawToken = String(req.query.token || '').trim();
  const method = req.query.method === 'qr' ? 'qr' : rawToken ? 'token' : 'id';

  if (!rawId && !rawToken) {
    return res.status(400).json({ error: 'Provide either a Certificate ID or a Signed Token' });
  }

  let certRow = null;
  let sigResult = null;
  let lookupId = rawId;

  if (rawToken) {
    sigResult = verifySignedToken(rawToken, db);
    if (sigResult.payload?.id) {
      lookupId = sigResult.payload.id;
    }
  }

  if (lookupId) {
    certRow = db
      .prepare(`
        SELECT c.*, t.name AS template_name, t.file_path AS template_file_path,
               t.render_image_path AS template_render_image_path,
               t.mime_type AS template_mime_type, t.width AS template_width,
               t.height AS template_height, t.fields_json AS template_fields_json
        FROM certificates c
        LEFT JOIN templates t ON t.id = c.template_id
        WHERE LOWER(c.id) = LOWER(?)
      `)
      .get(lookupId);
  }

  // If looked up by ID only, verify the stored cryptographic token as well
  if (!rawToken && certRow) {
    sigResult = verifySignedToken(certRow.token, db);
  }

  // Detect payload mismatch if both ID and Token were provided
  const idMatchesToken =
    !rawId || !sigResult?.payload?.id || rawId.toLowerCase() === String(sigResult.payload.id).toLowerCase();

  const signatureValid = Boolean(sigResult?.signatureValid) && idMatchesToken;

  let registryStatus = 'not_found';
  if (certRow) {
    registryStatus = certRow.status === 'revoked' ? 'revoked' : 'active';
  }

  let overallStatus = 'invalid';
  if (signatureValid && registryStatus === 'active') {
    overallStatus = 'verified';
  } else if (signatureValid && registryStatus === 'revoked') {
    overallStatus = 'revoked';
  } else if (signatureValid && registryStatus === 'not_found') {
    overallStatus = 'signature_only';
  } else if (!signatureValid && certRow) {
    overallStatus = 'tampered';
  } else {
    overallStatus = 'not_found';
  }

  db.prepare(
    'INSERT INTO verification_logs (certificate_id, method, signature_valid, registry_status, checked_at) VALUES (?, ?, ?, ?, ?)'
  ).run(
    certRow?.id || lookupId || null,
    method,
    signatureValid ? 1 : 0,
    signatureValid ? registryStatus : certRow ? 'tampered' : 'not_found',
    new Date().toISOString()
  );

  const claimSource = sigResult?.payload || null;
  const certificateData = certRow
    ? {
        id: certRow.id,
        templateId: certRow.template_id,
        templateName: certRow.template_name,
        recipientName: certRow.recipient_name,
        issuerName: certRow.issuer_name,
        issueDate: certRow.issue_date,
        fields: JSON.parse(certRow.fields_json || '{}'),
        status: certRow.status,
        revokedAt: certRow.revoked_at,
        revocationReason: certRow.revocation_reason,
        createdAt: certRow.created_at,
        kid: certRow.kid,
      }
    : signatureValid && claimSource
      ? {
          id: claimSource.id,
          templateId: claimSource.tid,
          templateName: claimSource.tname || 'Unknown Template',
          recipientName: claimSource.rec,
          issuerName: claimSource.iss || '',
          issueDate: claimSource.iat,
          fields: claimSource.fields || {},
          status: 'unregistered',
          kid: sigResult.header?.kid,
        }
      : null;

  res.json({
    overallStatus,
    signatureValid,
    registryStatus,
    cryptographicProof: {
      algorithm: 'Ed25519 (EdDSA)',
      kid: sigResult?.header?.kid || certRow?.kid || null,
      fingerprint: sigResult?.keyInfo?.fingerprint || null,
      error: !idMatchesToken
        ? 'Certificate ID does not match the signed token payload'
        : sigResult?.error || null,
    },
    certificate: certificateData,
    canDownloadPdf: Boolean(certRow && certRow.status === 'active' && signatureValid),
  });
});

router.get('/certificates/:id/pdf', async (req, res) => {
  const db = getDb();
  const cert = db.prepare('SELECT * FROM certificates WHERE LOWER(id) = LOWER(?)').get(req.params.id);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });
  if (cert.status !== 'active') {
    return res.status(403).json({ error: 'This certificate has been revoked and cannot be downloaded' });
  }

  const template = db.prepare('SELECT * FROM templates WHERE id = ?').get(cert.template_id);
  if (!template) return res.status(404).json({ error: 'Template not found' });

  const baseUrl = resolvePublicBaseUrl(req);
  const verificationUrl = buildVerificationUrl(baseUrl, cert);
  const pdfBuf = await generateCertificatePdf({ template, certificate: cert, verificationUrl, db });

  const safeName = cert.recipient_name.replace(/[^a-z0-9_-]+/gi, '_') || cert.id;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${cert.id}.pdf"`);
  res.send(pdfBuf);
});

export default router;
