import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../..');
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const FONTS_DIR = path.resolve(DATA_DIR, 'fonts');
export const DB_PATH = path.resolve(DATA_DIR, 'certificates.db');
export const DIST_CLIENT_DIR = path.resolve(ROOT_DIR, 'dist/client');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(FONTS_DIR, { recursive: true });

function loadOrCreateSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return process.env.SESSION_SECRET;
  }
  const secretPath = path.resolve(DATA_DIR, '.session_secret');
  if (fs.existsSync(secretPath)) {
    return fs.readFileSync(secretPath, 'utf8').trim();
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretPath, generated, { mode: 0o600 });
  return generated;
}

export const PORT = Number(process.env.PORT || 3001);
export const SESSION_SECRET = loadOrCreateSessionSecret();
export const SESSION_COOKIE_NAME = 'certverify_session';
