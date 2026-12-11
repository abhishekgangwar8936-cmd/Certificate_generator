import os from 'node:os';

export function getLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      // Ignore link-local 169.254.x.x
      if (addr.address.startsWith('169.254.')) continue;
      const lowerName = name.toLowerCase();
      const score =
        lowerName.includes('wi-fi') || lowerName.includes('wifi')
          ? 3
          : lowerName.includes('ethernet')
            ? 2
            : lowerName.includes('vethernet') || lowerName.includes('wsl') || lowerName.includes('docker')
              ? 0
              : 1;
      candidates.push({ address: addr.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || null;
}

function extractOriginFromReq(req) {
  if (req.headers.origin && /^https?:\/\//i.test(req.headers.origin)) {
    return req.headers.origin.replace(/\/+$/, '');
  }
  if (req.headers.referer && /^https?:\/\//i.test(req.headers.referer)) {
    try {
      const u = new URL(req.headers.referer);
      return `${u.protocol}//${u.host}`;
    } catch {
      // ignore
    }
  }
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:5173';
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  return `${proto}://${host}`;
}

export function resolvePublicBaseUrl(req, db) {
  // 1. Admin-configured override in SQLite settings
  if (db) {
    const saved = db.prepare("SELECT value FROM settings WHERE key = 'public_base_url'").get();
    if (saved?.value && /^https?:\/\//i.test(saved.value)) {
      return saved.value.replace(/\/+$/, '');
    }
  }

  // 2. Environment variable override
  if (process.env.PUBLIC_URL && /^https?:\/\//i.test(process.env.PUBLIC_URL)) {
    return process.env.PUBLIC_URL.replace(/\/+$/, '');
  }

  // 3. Explicit client override ONLY if non-localhost
  if (req.body?.publicBaseUrl && /^https?:\/\//i.test(req.body.publicBaseUrl)) {
    try {
      const u = new URL(req.body.publicBaseUrl);
      if (u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
        return `${u.protocol}//${u.host}`;
      }
    } catch {
      // ignore
    }
  }

  // 4. Request origin/referer — swap localhost -> LAN IP so phone QR scans work on Wi-Fi!
  const rawOrigin = extractOriginFromReq(req);
  try {
    const u = new URL(rawOrigin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
      const lanIp = getLanIp();
      if (lanIp) {
        return `${u.protocol}//${lanIp}${u.port ? `:${u.port}` : ''}`;
      }
    }
    return `${u.protocol}//${u.host}`;
  } catch {
    return rawOrigin;
  }
}
