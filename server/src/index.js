import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { DIST_CLIENT_DIR, FONTS_DIR, PORT, UPLOADS_DIR } from './config.js';
import { initDb } from './db.js';
import { ensureActiveSigningKey } from './crypto.js';
import { readStoredFile } from './storage.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import authRoutes from './routes/auth.js';
import templateRoutes from './routes/templates.js';
import certificateRoutes from './routes/certificates.js';
import publicRoutes from './routes/public.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Initialize DB (PostgreSQL via DATABASE_URL, or SQLite locally) and Ed25519 keypair
const db = await initDb();
await ensureActiveSigningKey(db);

// Baseline security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Strict CORS: never reflect arbitrary untrusted origins with credentials in production
const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors((req, cb) => {
    const origin = req.headers.origin;
    if (!origin) return cb(null, { origin: false });
    if (process.env.NODE_ENV !== 'production') {
      return cb(null, { origin: true, credentials: true });
    }
    try {
      const originHost = new URL(origin).host;
      const reqHost = req.get('x-forwarded-host') || req.get('host');
      if (originHost === reqHost || configuredOrigins.includes(origin)) {
        return cb(null, { origin: true, credentials: true });
      }
    } catch {
      // invalid origin header
    }
    return cb(null, { origin: false });
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '6mb' }));

// Request timeout safeguard so slow/stalled handlers never hang sockets forever
app.use((req, res, next) => {
  const timeoutMs = req.path.includes('bulk-zip') ? 90_000 : 30_000;
  res.setTimeout(timeoutMs, () => {
    if (!res.headersSent) {
      res.status(504).json({ error: 'Request timed out. Please try again.' });
    }
  });
  next();
});

// Sandbox uploaded files (prevents script execution if an uploaded SVG is opened directly)
// Falls back to DB stored_files if local ephemeral container disk restarted
app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  },
  express.static(UPLOADS_DIR),
  async (req, res, next) => {
    const safeName = path.basename(req.path || '');
    if (!safeName) return next();
    const stored = await readStoredFile(db, 'uploads', safeName);
    if (!stored) return next();
    if (stored.mimeType) res.type(stored.mimeType);
    res.send(stored.buffer);
  }
);

app.use(
  '/fonts',
  express.static(FONTS_DIR),
  async (req, res, next) => {
    const safeName = path.basename(req.path || '');
    if (!safeName) return next();
    const stored = await readStoredFile(db, 'fonts', safeName);
    if (!stored) return next();
    if (stored.mimeType) res.type(stored.mimeType);
    res.send(stored.buffer);
  }
);

// Rate limiting on sensitive and public verification endpoints
const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyPrefix: 'auth',
  message: 'Too many login attempts. Please wait 15 minutes and try again.',
});
const verifyLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyPrefix: 'verify',
  message: 'Too many verification requests. Please slow down.',
});
const externalVerifyLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  keyPrefix: 'verify-ext',
  message: 'Too many external verification requests. Please wait a minute.',
});
const pdfLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyPrefix: 'pdf',
  message: 'Too many PDF download requests. Please wait a minute.',
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/setup', authLimiter);
app.use('/api/auth/register-request', authLimiter);
app.use('/api/auth/verify-email', authLimiter);
app.use('/api/public/verify', verifyLimiter);
app.use('/api/public/verify-external', externalVerifyLimiter);
app.use('/api/public/certificates', pdfLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/public', publicRoutes);

app.get('/api/health', async (_req, res) => {
  try {
    await db.get('SELECT 1 AS ok');
    res.json({
      ok: true,
      db: db.isPostgres ? 'postgres' : 'sqlite',
      time: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({ ok: false, error: 'Database unavailable' });
  }
});

// Serve built client in production
if (fs.existsSync(DIST_CLIENT_DIR)) {
  app.use(express.static(DIST_CLIENT_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/') || req.path.startsWith('/fonts/')) {
      return next();
    }
    res.sendFile(path.join(DIST_CLIENT_DIR, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Uploaded file is too large (max 25MB).' });
  }
  console.error('Server error:', err);
  const status = err.status || 500;
  const message =
    process.env.NODE_ENV === 'production' && status >= 500
      ? 'Internal server error'
      : err.message || 'Internal server error';
  res.status(status).json({ error: message });
});

const server = app.listen(PORT, () => {
  console.log(`Certify API listening on http://localhost:${PORT}`);
});
server.requestTimeout = 35_000;
server.headersTimeout = 40_000;

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    try {
      await db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});
