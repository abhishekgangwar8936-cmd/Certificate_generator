import express from 'express';
import { getDb } from '../db.js';
import { SESSION_COOKIE_NAME } from '../config.js';
import {
  createSessionToken,
  hashPassword,
  verifyPassword,
  verifySessionToken,
} from '../crypto.js';
import { requireAdmin } from '../middleware/auth.js';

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

router.get('/status', (req, res) => {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM admins').get();
  const needsSetup = countRow.count === 0;
  const session = verifySessionToken(req.cookies?.[SESSION_COOKIE_NAME]);

  res.json({
    needsSetup,
    authenticated: Boolean(session),
    user: session ? { id: session.sub, username: session.username } : null,
  });
});

router.post('/setup', (req, res) => {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM admins').get();
  if (countRow.count > 0) {
    return res.status(409).json({ error: 'Admin account is already configured. Please sign in.' });
  }

  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim();
  if (cleanUser.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const { hash, salt } = hashPassword(String(password));
  const now = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO admins (username, password_hash, salt, created_at) VALUES (?, ?, ?, ?)')
    .run(cleanUser, hash, salt, now);

  const admin = { id: Number(info.lastInsertRowid), username: cleanUser };
  const token = createSessionToken(admin);
  setSessionCookie(res, token);

  res.status(201).json({
    authenticated: true,
    user: admin,
  });
});

router.post('/login', (req, res) => {
  const db = getDb();
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim();

  const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(cleanUser);
  if (!admin || !verifyPassword(String(password || ''), admin.password_hash, admin.salt)) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  const token = createSessionToken(admin);
  setSessionCookie(res, token);

  res.json({
    authenticated: true,
    user: { id: admin.id, username: admin.username },
  });
});

router.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

router.post('/change-password', requireAdmin, (req, res) => {
  const db = getDb();
  const { currentPassword, newPassword } = req.body || {};
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.sub);
  if (!admin || !verifyPassword(String(currentPassword || ''), admin.password_hash, admin.salt)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  if (!newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }
  const { hash, salt } = hashPassword(String(newPassword));
  db.prepare('UPDATE admins SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, admin.id);
  res.json({ ok: true });
});

export default router;
