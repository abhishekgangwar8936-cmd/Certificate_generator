import crypto from 'node:crypto';
import { SESSION_SECRET } from './config.js';

export function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

export function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalJson).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

export function generateEd25519KeyRecord() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicKeyDer = publicKey.export({ type: 'spki', format: 'der' });
  const publicKeyJwk = publicKey.export({ format: 'jwk' });
  const fingerprint = crypto.createHash('sha256').update(publicKeyDer).digest('hex');
  const kid = `ed25519-${fingerprint.slice(0, 12)}`;
  const jwkWithKid = { ...publicKeyJwk, kid, alg: 'EdDSA', use: 'sig' };

  return {
    kid,
    algorithm: 'Ed25519',
    public_key_pem: publicKeyPem,
    private_key_pem: privateKeyPem,
    public_key_jwk: JSON.stringify(jwkWithKid),
    fingerprint,
    created_at: new Date().toISOString(),
  };
}

export async function ensureActiveSigningKey(db) {
  const active = await db.get('SELECT * FROM signing_keys WHERE is_active = 1 LIMIT 1');
  if (active) return active;

  const key = generateEd25519KeyRecord();
  await db.run(
    `INSERT INTO signing_keys (kid, algorithm, public_key_pem, private_key_pem, public_key_jwk, fingerprint, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    [
      key.kid,
      key.algorithm,
      key.public_key_pem,
      key.private_key_pem,
      key.public_key_jwk,
      key.fingerprint,
      key.created_at,
    ]
  );
  return db.get('SELECT * FROM signing_keys WHERE kid = ?', [key.kid]);
}

export async function rotateSigningKey(db) {
  const newKey = generateEd25519KeyRecord();
  await db.transaction(async (tx) => {
    await tx.run('UPDATE signing_keys SET is_active = 0 WHERE is_active = 1');
    await tx.run(
      `INSERT INTO signing_keys (kid, algorithm, public_key_pem, private_key_pem, public_key_jwk, fingerprint, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        newKey.kid,
        newKey.algorithm,
        newKey.public_key_pem,
        newKey.private_key_pem,
        newKey.public_key_jwk,
        newKey.fingerprint,
        newKey.created_at,
      ]
    );
  });
  return db.get('SELECT * FROM signing_keys WHERE kid = ?', [newKey.kid]);
}

export function signCertificatePayload(payloadObj, keyRow) {
  const header = { alg: 'EdDSA', typ: 'CERT+JWS', kid: keyRow.kid };
  const payloadJson = canonicalJson(payloadObj);
  const headerB64u = base64UrlEncode(JSON.stringify(header));
  const payloadB64u = base64UrlEncode(payloadJson);
  const signingInput = `${headerB64u}.${payloadB64u}`;

  const privateKey = crypto.createPrivateKey(keyRow.private_key_pem);
  const sigBuf = crypto.sign(null, Buffer.from(signingInput, 'utf8'), privateKey);
  const signatureB64u = base64UrlEncode(sigBuf);

  return {
    payloadJson,
    signature: signatureB64u,
    token: `${signingInput}.${signatureB64u}`,
  };
}

export async function verifySignedToken(token, db) {
  try {
    if (!token || typeof token !== 'string') {
      return { signatureValid: false, error: 'Missing token' };
    }
    const parts = token.trim().split('.');
    if (parts.length !== 3) {
      return { signatureValid: false, error: 'Malformed token format' };
    }

    const [headerB64u, payloadB64u, sigB64u] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64u).toString('utf8'));
    const payloadJson = base64UrlDecode(payloadB64u).toString('utf8');
    const payload = JSON.parse(payloadJson);
    const sigBuf = base64UrlDecode(sigB64u);

    if (header.alg !== 'EdDSA' || !header.kid) {
      return { signatureValid: false, header, payload, error: 'Unsupported token algorithm or missing key ID' };
    }

    const keyRow = await db.get('SELECT * FROM signing_keys WHERE kid = ?', [header.kid]);
    if (!keyRow) {
      return { signatureValid: false, header, payload, error: `Unknown signing key (${header.kid})` };
    }

    const publicKey = crypto.createPublicKey(keyRow.public_key_pem);
    const signingInput = `${headerB64u}.${payloadB64u}`;
    const isValid = crypto.verify(null, Buffer.from(signingInput, 'utf8'), publicKey, sigBuf);

    return {
      signatureValid: isValid,
      header,
      payload,
      keyInfo: {
        kid: keyRow.kid,
        algorithm: keyRow.algorithm,
        fingerprint: keyRow.fingerprint,
        isActive: Boolean(keyRow.is_active),
      },
      error: isValid ? null : 'Cryptographic signature verification failed',
    };
  } catch (err) {
    return { signatureValid: false, error: err.message || 'Invalid signed token' };
  }
}

function formatGroupsOf4(raw24) {
  return raw24.match(/.{1,4}/g).join('-');
}

export function generateCertificateId() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const alphabet = upper + lower + digits;

  for (let attempt = 0; attempt < 12; attempt++) {
    const bytes = crypto.randomBytes(24);
    let out = '';
    let hasUpper = false;
    let hasLower = false;
    let hasDigit = false;
    for (let i = 0; i < 24; i++) {
      const ch = alphabet[bytes[i] % alphabet.length];
      if (upper.includes(ch)) hasUpper = true;
      else if (lower.includes(ch)) hasLower = true;
      else hasDigit = true;
      out += ch;
    }
    if (hasUpper && hasLower && hasDigit) return formatGroupsOf4(out);
  }

  // Deterministic fallback guaranteed to have uppercase, lowercase, digits, and length 24
  return formatGroupsOf4(`Ab${crypto.randomBytes(10).toString('hex').toUpperCase()}z9`);
}

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password, storedHash, salt) {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function createSessionToken(admin) {
  const payload = {
    sub: admin.id,
    username: admin.username,
    email: admin.email || null,
    role: admin.role || 'owner',
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(base64UrlDecode(body).toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}
