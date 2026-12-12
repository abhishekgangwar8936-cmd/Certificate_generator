import crypto from 'node:crypto';
import express from 'express';
import { getDb } from '../db.js';
import { SESSION_COOKIE_NAME } from '../config.js';
import {
  createSessionToken,
  hashPassword,
  verifyPassword,
  verifySessionToken,
} from '../crypto.js';
import {
  isEmailDeliveryConfigured,
  sendApprovalEmail,
  sendVerificationEmail,
  sha256Hex,
  validateRealEmail,
} from '../email.js';
import { resolvePublicBaseUrl } from '../network.js';
import { requireAdmin, requireOwner } from '../middleware/auth.js';
import { verifyTurnstileIfEnabled } from '../middleware/antiBot.js';

const router = express.Router();

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

router.get('/status', async (req, res) => {
  const db = getDb();
  const countRow = await db.get('SELECT COUNT(*) AS count FROM admins');
  const needsSetup = Number(countRow?.count || 0) === 0;
  const session = verifySessionToken(req.cookies?.[SESSION_COOKIE_NAME]);

  let currentUser = null;
  if (session) {
    const dbUser = await db.get(
      'SELECT id, username, email, role, status FROM admins WHERE id = ?',
      [session.sub]
    );
    if (dbUser && dbUser.status === 'active') {
      currentUser = {
        id: Number(dbUser.id),
        username: dbUser.username,
        email: dbUser.email || null,
        role: dbUser.role || 'owner',
      };
    }
  }

  res.json({
    needsSetup,
    authenticated: Boolean(currentUser),
    user: currentUser,
    emailConfigured: isEmailDeliveryConfigured(),
  });
});

router.post('/setup', async (req, res) => {
  const db = getDb();
  const countRow = await db.get('SELECT COUNT(*) AS count FROM admins');
  if (Number(countRow?.count || 0) > 0) {
    return res.status(409).json({ error: 'Owner account is already configured. Please sign in.' });
  }

  const { username, email, password } = req.body || {};
  const cleanUser = String(username || '').trim();
  if (cleanUser.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  let cleanEmail = null;
  if (email && String(email).trim()) {
    try {
      cleanEmail = await validateRealEmail(email);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }

  const { hash, salt } = hashPassword(String(password));
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO admins (username, email, password_hash, salt, role, status, email_verified, created_at)
     VALUES (?, ?, ?, ?, 'owner', 'active', 1, ?)`,
    [cleanUser, cleanEmail, hash, salt, now]
  );

  const created = await db.get('SELECT id, username, email, role FROM admins WHERE username = ?', [
    cleanUser,
  ]);
  const admin = {
    id: Number(created.id),
    username: created.username,
    email: created.email || null,
    role: created.role || 'owner',
  };
  const token = createSessionToken(admin);
  setSessionCookie(res, token);

  await db.run(
    `INSERT INTO login_logs (admin_id, identifier, username, email, success, reason, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, 1, 'owner_setup', ?, ?, ?)`,
    [
      admin.id,
      cleanUser,
      admin.username,
      admin.email,
      req.ip || null,
      String(req.get('user-agent') || '').slice(0, 250),
      now,
    ]
  );

  res.status(201).json({
    authenticated: true,
    user: admin,
  });
});

router.post('/register-request', verifyTurnstileIfEnabled, async (req, res) => {
  const db = getDb();
  const { email, username, password } = req.body || {};

  let cleanEmail;
  try {
    cleanEmail = await validateRealEmail(email);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const cleanUser = String(username || '').trim();
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(cleanUser)) {
    return res.status(400).json({
      error: 'Username must be 3–40 characters (letters, numbers, dot, underscore, or hyphen).',
    });
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const existingEmail = await db.get('SELECT id FROM admins WHERE LOWER(email) = LOWER(?)', [
    cleanEmail,
  ]);
  if (existingEmail) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const existingUser = await db.get('SELECT id FROM admins WHERE LOWER(username) = LOWER(?)', [
    cleanUser,
  ]);
  if (existingUser) {
    return res.status(409).json({ error: 'That username is already taken.' });
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const otpHash = sha256Hex(otp);
  const tokenHash = sha256Hex(rawToken);
  const { hash, salt } = hashPassword(String(password));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  const verificationId = crypto.randomUUID();

  const baseUrl = await resolvePublicBaseUrl(req, db);
  const verifyLink = `${baseUrl}/admin?verify=${encodeURIComponent(rawToken)}`;

  // Send OTP + verification link email before storing pending verification
  try {
    await sendVerificationEmail({
      to: cleanEmail,
      username: cleanUser,
      otp,
      verifyLink,
    });
  } catch (err) {
    return res.status(503).json({
      error: err.message || 'Unable to send verification email right now.',
    });
  }

  await db.run('DELETE FROM email_verifications WHERE LOWER(email) = LOWER(?)', [cleanEmail]);
  await db.run(
    `INSERT INTO email_verifications (
      id, email, username, password_hash, salt, otp_hash, token_hash, attempts, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      verificationId,
      cleanEmail,
      cleanUser,
      hash,
      salt,
      otpHash,
      tokenHash,
      expiresAt,
      now.toISOString(),
    ]
  );

  res.status(200).json({
    ok: true,
    email: cleanEmail,
    message: 'Verification OTP and link sent to your email address.',
  });
});

router.post('/verify-email', async (req, res) => {
  const db = getDb();
  const { email, otp, token } = req.body || {};
  const nowIso = new Date().toISOString();

  let row = null;
  if (token) {
    row = await db.get('SELECT * FROM email_verifications WHERE token_hash = ?', [
      sha256Hex(String(token).trim()),
    ]);
    if (!row) {
      return res.status(400).json({ error: 'Verification link is invalid or has already been used.' });
    }
  } else {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOtp = String(otp || '').trim();
    if (!cleanEmail || !cleanOtp) {
      return res.status(400).json({ error: 'Email and 6-digit OTP are required.' });
    }
    row = await db.get(
      'SELECT * FROM email_verifications WHERE LOWER(email) = LOWER(?) ORDER BY created_at DESC LIMIT 1',
      [cleanEmail]
    );
    if (!row) {
      return res.status(400).json({ error: 'No pending verification found for this email.' });
    }
    if (Number(row.attempts || 0) >= 5) {
      await db.run('DELETE FROM email_verifications WHERE id = ?', [row.id]);
      return res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new code.' });
    }
    if (sha256Hex(cleanOtp) !== row.otp_hash) {
      await db.run('UPDATE email_verifications SET attempts = attempts + 1 WHERE id = ?', [row.id]);
      return res.status(400).json({ error: 'Incorrect OTP code.' });
    }
  }

  if (row.expires_at < nowIso) {
    await db.run('DELETE FROM email_verifications WHERE id = ?', [row.id]);
    return res.status(400).json({ error: 'Verification code/link has expired. Please request a new one.' });
  }

  try {
    await db.transaction(async (tx) => {
      const dup = await tx.get(
        'SELECT id FROM admins WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)',
        [row.email, row.username]
      );
      if (dup) {
        throw new Error('This email or username has already been registered.');
      }
      await tx.run(
        `INSERT INTO admins (username, email, password_hash, salt, role, status, email_verified, created_at)
         VALUES (?, ?, ?, ?, 'admin', 'pending_approval', 1, ?)`,
        [row.username, row.email, row.password_hash, row.salt, nowIso]
      );
      await tx.run('DELETE FROM email_verifications WHERE id = ?', [row.id]);
    });
  } catch (err) {
    return res.status(409).json({ error: err.message });
  }

  res.json({
    ok: true,
    email: row.email,
    username: row.username,
    status: 'pending_approval',
    message: 'Email verified! Your account is now waiting for owner approval.',
  });
});

router.post('/login', verifyTurnstileIfEnabled, async (req, res) => {
  const db = getDb();
  const { username, identifier, password } = req.body || {};
  const loginId = String(identifier || username || '').trim();
  const ipAddress = req.ip || null;
  const userAgent = String(req.get('user-agent') || '').slice(0, 250);
  const nowIso = new Date().toISOString();

  const recordLogin = async ({ adminId = null, uname = null, email = null, success, reason }) => {
    await db.run(
      `INSERT INTO login_logs (admin_id, identifier, username, email, success, reason, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [adminId, loginId.slice(0, 200), uname, email, success ? 1 : 0, reason, ipAddress, userAgent, nowIso]
    );
  };

  const admin = await db.get(
    'SELECT * FROM admins WHERE LOWER(username) = LOWER(?) OR (email IS NOT NULL AND LOWER(email) = LOWER(?))',
    [loginId, loginId]
  );

  if (!admin || !verifyPassword(String(password || ''), admin.password_hash, admin.salt)) {
    await recordLogin({
      adminId: admin ? Number(admin.id) : null,
      uname: admin?.username || null,
      email: admin?.email || null,
      success: false,
      reason: 'invalid_credentials',
    });
    return res.status(401).json({ error: 'Invalid username/email or password' });
  }

  if (admin.status === 'pending_approval') {
    await recordLogin({
      adminId: Number(admin.id),
      uname: admin.username,
      email: admin.email || null,
      success: false,
      reason: 'pending_approval',
    });
    return res.status(403).json({
      error: 'Your email is verified, but your account is waiting for owner approval.',
    });
  }
  if (admin.status !== 'active') {
    await recordLogin({
      adminId: Number(admin.id),
      uname: admin.username,
      email: admin.email || null,
      success: false,
      reason: 'rejected',
    });
    return res.status(403).json({
      error: 'Your account request was not approved by the owner.',
    });
  }

  const userObj = {
    id: Number(admin.id),
    username: admin.username,
    email: admin.email || null,
    role: admin.role || 'owner',
  };
  const token = createSessionToken(userObj);
  setSessionCookie(res, token);

  await recordLogin({
    adminId: userObj.id,
    uname: userObj.username,
    email: userObj.email,
    success: true,
    reason: 'login',
  });

  res.json({
    authenticated: true,
    user: userObj,
  });
});

router.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

router.post('/change-password', requireAdmin, async (req, res) => {
  const db = getDb();
  const { currentPassword, newPassword } = req.body || {};
  const admin = await db.get('SELECT * FROM admins WHERE id = ?', [req.admin.sub]);
  if (!admin || !verifyPassword(String(currentPassword || ''), admin.password_hash, admin.salt)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  if (!newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }
  const { hash, salt } = hashPassword(String(newPassword));
  await db.run('UPDATE admins SET password_hash = ?, salt = ? WHERE id = ?', [hash, salt, admin.id]);
  res.json({ ok: true });
});

router.get('/accounts', requireOwner, async (_req, res) => {
  const db = getDb();
  const rows = await db.all(
    `SELECT id, username, email, role, status, email_verified, created_at
     FROM admins
     ORDER BY CASE WHEN status = 'pending_approval' THEN 0 ELSE 1 END, created_at DESC`
  );
  res.json(
    rows.map((r) => ({
      id: Number(r.id),
      username: r.username,
      email: r.email || null,
      role: r.role || 'owner',
      status: r.status || 'active',
      emailVerified: Boolean(r.email_verified),
      createdAt: r.created_at,
    }))
  );
});

router.post('/accounts/:id/approve', requireOwner, async (req, res) => {
  const db = getDb();
  const target = await db.get('SELECT * FROM admins WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'Account not found' });

  await db.run("UPDATE admins SET status = 'active' WHERE id = ?", [target.id]);
  const baseUrl = await resolvePublicBaseUrl(req, db);
  await sendApprovalEmail({
    to: target.email,
    username: target.username,
    loginUrl: `${baseUrl}/admin`,
  });
  res.json({ ok: true });
});

router.post('/accounts/:id/reject', requireOwner, async (req, res) => {
  const db = getDb();
  const target = await db.get('SELECT * FROM admins WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'Account not found' });
  if (target.role === 'owner') {
    return res.status(400).json({ error: 'Cannot reject the owner account' });
  }
  await db.run("UPDATE admins SET status = 'rejected' WHERE id = ?", [target.id]);
  res.json({ ok: true });
});

router.delete('/accounts/:id', requireOwner, async (req, res) => {
  const db = getDb();
  const target = await db.get('SELECT * FROM admins WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'Account not found' });
  if (target.role === 'owner') {
    return res.status(400).json({ error: 'Cannot delete the owner account' });
  }
  await db.run('DELETE FROM admins WHERE id = ?', [target.id]);
  res.json({ ok: true });
});

router.get('/login-logs', requireOwner, async (_req, res) => {
  const db = getDb();
  const totalSuccessful = Number(
    (await db.get('SELECT COUNT(*) AS c FROM login_logs WHERE success = 1'))?.c || 0
  );
  const totalFailed = Number(
    (await db.get('SELECT COUNT(*) AS c FROM login_logs WHERE success = 0'))?.c || 0
  );
  const uniqueUsers = Number(
    (await db.get('SELECT COUNT(DISTINCT admin_id) AS c FROM login_logs WHERE success = 1 AND admin_id IS NOT NULL'))?.c || 0
  );
  const perUserCounts = await db.all(`
    SELECT COALESCE(username, identifier) AS username, email,
           COUNT(*) AS login_count, MAX(created_at) AS last_login_at
    FROM login_logs
    WHERE success = 1
    GROUP BY admin_id, COALESCE(username, identifier), email
    ORDER BY login_count DESC, last_login_at DESC
  `);
  const recentLogs = await db.all(
    `SELECT id, admin_id, identifier, username, email, success, reason, ip_address, created_at
     FROM login_logs
     ORDER BY created_at DESC
     LIMIT 50`
  );

  res.json({
    totalSuccessful,
    totalFailed,
    uniqueUsers,
    perUserCounts: perUserCounts.map((r) => ({
      username: r.username,
      email: r.email || null,
      loginCount: Number(r.login_count || 0),
      lastLoginAt: r.last_login_at,
    })),
    recentLogs: recentLogs.map((r) => ({
      id: Number(r.id),
      adminId: r.admin_id !== null && r.admin_id !== undefined ? Number(r.admin_id) : null,
      identifier: r.identifier,
      username: r.username || null,
      email: r.email || null,
      success: Boolean(r.success),
      reason: r.reason || '',
      ipAddress: r.ip_address || '',
      createdAt: r.created_at,
    })),
  });
});

export default router;
