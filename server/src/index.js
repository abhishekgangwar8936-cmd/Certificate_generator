import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { DIST_CLIENT_DIR, FONTS_DIR, PORT, UPLOADS_DIR } from './config.js';
import { getDb } from './db.js';
import { ensureActiveSigningKey } from './crypto.js';
import authRoutes from './routes/auth.js';
import templateRoutes from './routes/templates.js';
import certificateRoutes from './routes/certificates.js';
import publicRoutes from './routes/public.js';

const app = express();
app.set('trust proxy', 1);

// Initialize DB and Ed25519 signing keypair at startup
const db = getDb();
ensureActiveSigningKey(db);

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));

app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/fonts', express.static(FONTS_DIR));

app.use('/api/auth', authRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/public', publicRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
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
  console.error('Server error:', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`CertVerify API listening on http://localhost:${PORT}`);
});
