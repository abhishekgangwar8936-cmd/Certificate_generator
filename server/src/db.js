import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { DB_PATH } from './config.js';

const { Pool } = pg;

let dbAdapter = null;

function toPgSql(sql) {
  let idx = 0;
  let inSingleQuote = false;
  let out = '';

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      idx++;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function createSqliteAdapter(sqliteDb) {
  const wrapRunner = (conn) => ({
    isPostgres: false,
    async get(sql, params = []) {
      return conn.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return conn.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const info = conn.prepare(sql).run(...params);
      return {
        lastInsertRowid: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : undefined,
        changes: Number(info.changes || 0),
      };
    },
    async exec(sql) {
      conn.exec(sql);
    },
  });

  const base = wrapRunner(sqliteDb);
  return {
    ...base,
    async transaction(fn) {
      sqliteDb.exec('BEGIN');
      try {
        const result = await fn(base);
        sqliteDb.exec('COMMIT');
        return result;
      } catch (err) {
        sqliteDb.exec('ROLLBACK');
        throw err;
      }
    },
    async close() {
      sqliteDb.close();
    },
  };
}

function createPostgresAdapter(pool) {
  const wrapClient = (client) => ({
    isPostgres: true,
    async get(sql, params = []) {
      const res = await client.query(toPgSql(sql), params);
      return res.rows[0];
    },
    async all(sql, params = []) {
      const res = await client.query(toPgSql(sql), params);
      return res.rows;
    },
    async run(sql, params = []) {
      const res = await client.query(toPgSql(sql), params);
      return {
        lastInsertRowid: res.rows?.[0]?.id !== undefined ? Number(res.rows[0].id) : undefined,
        changes: Number(res.rowCount || 0),
      };
    },
    async exec(sql) {
      await client.query(sql);
    },
  });

  const base = wrapClient(pool);
  return {
    ...base,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const tx = wrapClient(client);
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

async function runSchema(db, isPostgres) {
  const idCol = isPostgres ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const floatCol = isPostgres ? 'DOUBLE PRECISION' : 'REAL';
  const blobCol = isPostgres ? 'BYTEA' : 'BLOB';

  await db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id ${idCol},
      username TEXT NOT NULL UNIQUE,
      email TEXT,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      status TEXT NOT NULL DEFAULT 'active',
      email_verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_verifications (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS signing_keys (
      kid TEXT PRIMARY KEY,
      algorithm TEXT NOT NULL,
      public_key_pem TEXT NOT NULL,
      private_key_pem TEXT NOT NULL,
      public_key_jwk TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_fonts (
      id TEXT PRIMARY KEY,
      owner_id INTEGER,
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      owner_id INTEGER,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_path TEXT NOT NULL,
      render_image_path TEXT,
      width ${floatCol} NOT NULL,
      height ${floatCol} NOT NULL,
      fields_json TEXT NOT NULL DEFAULT '[]',
      shared_by TEXT DEFAULT '',
      is_shared INTEGER NOT NULL DEFAULT 0,
      share_token TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id TEXT PRIMARY KEY,
      owner_id INTEGER,
      template_id TEXT,
      template_name TEXT DEFAULT '',
      recipient_name TEXT NOT NULL,
      issuer_name TEXT NOT NULL DEFAULT '',
      issue_date TEXT NOT NULL,
      fields_json TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      signature TEXT NOT NULL,
      token TEXT NOT NULL,
      kid TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      revoked_at TEXT,
      revocation_reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE SET NULL,
      FOREIGN KEY (kid) REFERENCES signing_keys(kid)
    );

    CREATE INDEX IF NOT EXISTS idx_certificates_template ON certificates(template_id);
    CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates(status);
    CREATE INDEX IF NOT EXISTS idx_certificates_recipient ON certificates(recipient_name);

    CREATE TABLE IF NOT EXISTS verification_logs (
      id ${idCol},
      certificate_id TEXT,
      method TEXT NOT NULL,
      signature_valid INTEGER NOT NULL,
      registry_status TEXT NOT NULL,
      checked_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS login_logs (
      id ${idCol},
      admin_id INTEGER,
      identifier TEXT NOT NULL,
      username TEXT,
      email TEXT,
      success INTEGER NOT NULL,
      reason TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_login_logs_created ON login_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      status_code INTEGER NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stored_files (
      key TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data ${blobCol} NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing databases created prior to email/approval/ownership fields
  if (isPostgres) {
    await db.exec(`
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS email TEXT;
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'owner';
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS email_verified INTEGER NOT NULL DEFAULT 1;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_email_lower ON admins (LOWER(email)) WHERE email IS NOT NULL;

      ALTER TABLE templates ADD COLUMN IF NOT EXISTS owner_id INTEGER;
      ALTER TABLE templates ADD COLUMN IF NOT EXISTS shared_by TEXT DEFAULT '';
      ALTER TABLE templates ADD COLUMN IF NOT EXISTS is_shared INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE templates ADD COLUMN IF NOT EXISTS share_token TEXT;
      ALTER TABLE certificates ADD COLUMN IF NOT EXISTS owner_id INTEGER;
      ALTER TABLE certificates ADD COLUMN IF NOT EXISTS template_name TEXT DEFAULT '';
      ALTER TABLE custom_fonts ADD COLUMN IF NOT EXISTS owner_id INTEGER;
      CREATE INDEX IF NOT EXISTS idx_templates_owner ON templates(owner_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_templates_share_token ON templates(share_token) WHERE share_token IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_certificates_owner ON certificates(owner_id);

      ALTER TABLE certificates ALTER COLUMN template_id DROP NOT NULL;
      ALTER TABLE certificates DROP CONSTRAINT IF EXISTS certificates_template_id_fkey;
      ALTER TABLE certificates ADD CONSTRAINT certificates_template_id_fkey
        FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE SET NULL;
    `);
  } else {
    const cols = await db.all('PRAGMA table_info(admins)');
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('email')) await db.exec('ALTER TABLE admins ADD COLUMN email TEXT');
    if (!names.has('role')) await db.exec("ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'");
    if (!names.has('status')) await db.exec("ALTER TABLE admins ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
    if (!names.has('email_verified')) await db.exec('ALTER TABLE admins ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1');
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_email_lower ON admins (LOWER(email)) WHERE email IS NOT NULL');

    const tplCols = await db.all('PRAGMA table_info(templates)');
    if (!tplCols.some((c) => c.name === 'owner_id')) {
      await db.exec('ALTER TABLE templates ADD COLUMN owner_id INTEGER');
    }
    if (!tplCols.some((c) => c.name === 'shared_by')) {
      await db.exec("ALTER TABLE templates ADD COLUMN shared_by TEXT DEFAULT ''");
    }
    if (!tplCols.some((c) => c.name === 'is_shared')) {
      await db.exec('ALTER TABLE templates ADD COLUMN is_shared INTEGER NOT NULL DEFAULT 0');
    }
    if (!tplCols.some((c) => c.name === 'share_token')) {
      await db.exec('ALTER TABLE templates ADD COLUMN share_token TEXT');
    }
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_templates_share_token ON templates(share_token) WHERE share_token IS NOT NULL');
    const certCols = await db.all('PRAGMA table_info(certificates)');
    const tplIdCol = certCols.find((c) => c.name === 'template_id');
    const hasTemplateName = certCols.some((c) => c.name === 'template_name');
    if (!certCols.some((c) => c.name === 'owner_id')) {
      await db.exec('ALTER TABLE certificates ADD COLUMN owner_id INTEGER');
    }
    if (!hasTemplateName) {
      await db.exec("ALTER TABLE certificates ADD COLUMN template_name TEXT DEFAULT ''");
    }
    // Migrate SQLite certificates table if template_id is still NOT NULL / ON DELETE RESTRICT
    if (tplIdCol && tplIdCol.notnull === 1) {
      await db.exec('PRAGMA foreign_keys = OFF;');
      await db.exec(`
        BEGIN;
        CREATE TABLE certificates_migrated (
          id TEXT PRIMARY KEY,
          owner_id INTEGER,
          template_id TEXT,
          template_name TEXT DEFAULT '',
          recipient_name TEXT NOT NULL,
          issuer_name TEXT NOT NULL DEFAULT '',
          issue_date TEXT NOT NULL,
          fields_json TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          signature TEXT NOT NULL,
          token TEXT NOT NULL,
          kid TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          revoked_at TEXT,
          revocation_reason TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE SET NULL,
          FOREIGN KEY (kid) REFERENCES signing_keys(kid)
        );
        INSERT INTO certificates_migrated (
          id, owner_id, template_id, template_name, recipient_name, issuer_name, issue_date,
          fields_json, payload_json, signature, token, kid, status, revoked_at, revocation_reason, created_at
        )
        SELECT id, owner_id, template_id, COALESCE(template_name, ''), recipient_name, issuer_name, issue_date,
               fields_json, payload_json, signature, token, kid, status, revoked_at, revocation_reason, created_at
        FROM certificates;
        DROP TABLE certificates;
        ALTER TABLE certificates_migrated RENAME TO certificates;
        CREATE INDEX IF NOT EXISTS idx_certificates_template ON certificates(template_id);
        CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates(status);
        CREATE INDEX IF NOT EXISTS idx_certificates_recipient ON certificates(recipient_name);
        COMMIT;
      `);
      await db.exec('PRAGMA foreign_keys = ON;');
    }
    const fontCols = await db.all('PRAGMA table_info(custom_fonts)');
    if (!fontCols.some((c) => c.name === 'owner_id')) {
      await db.exec('ALTER TABLE custom_fonts ADD COLUMN owner_id INTEGER');
    }
    await db.exec('CREATE INDEX IF NOT EXISTS idx_templates_owner ON templates(owner_id)');
    await db.exec('CREATE INDEX IF NOT EXISTS idx_certificates_owner ON certificates(owner_id)');
  }

  // Assign legacy unowned records to the primary owner account so they remain visible to the owner only
  const primaryOwner = await db.get("SELECT id FROM admins WHERE role = 'owner' ORDER BY id ASC LIMIT 1");
  if (primaryOwner) {
    await db.run('UPDATE templates SET owner_id = ? WHERE owner_id IS NULL', [primaryOwner.id]);
    await db.run('UPDATE certificates SET owner_id = ? WHERE owner_id IS NULL', [primaryOwner.id]);
    await db.run('UPDATE custom_fonts SET owner_id = ? WHERE owner_id IS NULL', [primaryOwner.id]);
  }
}

export async function initDb() {
  if (dbAdapter) return dbAdapter;

  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    const isLocal =
      databaseUrl.includes('localhost') ||
      databaseUrl.includes('127.0.0.1');

    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    });

    const adapter = createPostgresAdapter(pool);
    await runSchema(adapter, true);
    console.log('Connected to PostgreSQL database (persistent cloud mode)');
    dbAdapter = adapter;
    return dbAdapter;
  }

  const sqliteDb = new DatabaseSync(DB_PATH);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA busy_timeout = 5000;');
  sqliteDb.exec('PRAGMA foreign_keys = ON;');

  const adapter = createSqliteAdapter(sqliteDb);
  await runSchema(adapter, false);
  console.log(`Connected to SQLite database at ${DB_PATH}`);
  dbAdapter = adapter;
  return dbAdapter;
}

export function getDb() {
  if (!dbAdapter) {
    throw new Error('Database not initialized. Call initDb() first.');
  }
  return dbAdapter;
}
