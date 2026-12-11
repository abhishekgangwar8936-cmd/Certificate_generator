import dns from 'node:dns/promises';
import net from 'node:net';

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) return isPrivateOrReservedIpv4(clean);
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid verification URL.');
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('Only HTTP/HTTPS verification URLs are supported.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Private or local network URLs cannot be verified.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Private IP addresses cannot be verified.');
    }
    return parsed;
  }

  const addrs = await dns.lookup(hostname, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateOrReservedIp(a.address))) {
    throw new Error('URL resolves to a restricted or unreachable address.');
  }
  return parsed;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMeta(html, attrName, attrVal) {
  const re = new RegExp(
    `<meta[^>]+${attrName}=["']${attrVal}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const reAlt = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']${attrVal}["']`,
    'i'
  );
  const m = html.match(re) || html.match(reAlt);
  return m ? decodeHtmlEntities(m[1]) : '';
}

function stripHtmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCandidateIds(text) {
  if (!text) return [];
  const uuids = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) || [];
  const codes = text.match(/\b[A-Z0-9]{2,8}[-_][A-Z0-9-]{4,}\b/g) || [];
  return [...new Set([...uuids, ...codes])].slice(0, 8);
}

export async function verifyExternalCertificate({ url, extractedText = '', hasPdfSignature = false }) {
  let currentUrl = await assertSafePublicUrl(url);
  let res = null;

  for (let hop = 0; hop < 4; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Certify-Verifier/1.0 (+https://certify.local)',
          Accept: 'text/html,application/json,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      const nextRaw = new URL(loc, currentUrl).toString();
      currentUrl = await assertSafePublicUrl(nextRaw);
      continue;
    }
    break;
  }

  const finalUrl = currentUrl.toString();
  const domain = currentUrl.hostname.replace(/^www\./, '');
  const candidateIds = extractCandidateIds(`${finalUrl} ${extractedText}`);

  if (!res) {
    return {
      mode: 'external',
      status: 'manual_check',
      issuerDomain: domain,
      verificationUrl: finalUrl,
      httpStatus: null,
      title: '',
      description: '',
      matchedIds: [],
      hasPdfSignature: Boolean(hasPdfSignature),
      summary: 'Could not reach the issuer server directly. Use the official link below to inspect the record.',
    };
  }

  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  const rawBody = (await res.text()).slice(0, 512 * 1024);
  const lowerBody = rawBody.toLowerCase();

  const isBotGate =
    res.status === 403 ||
    res.status === 429 ||
    res.status === 503 ||
    lowerBody.includes('cf-browser-verification') ||
    lowerBody.includes('just a moment...') ||
    lowerBody.includes('challenge-platform');

  if (res.status === 404 || res.status === 410) {
    return {
      mode: 'external',
      status: 'not_found',
      issuerDomain: domain,
      verificationUrl: finalUrl,
      httpStatus: res.status,
      title: '',
      description: '',
      matchedIds: [],
      hasPdfSignature: Boolean(hasPdfSignature),
      summary: `The official issuer URL (${domain}) returned HTTP ${res.status} (record not found).`,
    };
  }

  let title = '';
  let description = '';
  let plainText = '';

  if (contentType.includes('application/json')) {
    try {
      const json = JSON.parse(rawBody);
      plainText = JSON.stringify(json);
      title = String(json.title || json.courseName || json.program || json.name || '');
      description = String(json.recipient || json.recipientName || json.issuedTo || '');
    } catch {
      plainText = rawBody;
    }
  } else {
    const titleMatch = rawBody.match(/<title[^>]*>([^<]+)<\/title>/i);
    title = extractMeta(rawBody, 'property', 'og:title') || (titleMatch ? decodeHtmlEntities(titleMatch[1]) : '');
    description =
      extractMeta(rawBody, 'property', 'og:description') ||
      extractMeta(rawBody, 'name', 'description');
    plainText = stripHtmlToText(rawBody);
  }

  const lowerText = `${title} ${description} ${plainText}`.toLowerCase();
  const matchedIds = candidateIds.filter((id) => lowerText.includes(id.toLowerCase()));
  const looksLikeEmptySpa =
    !isBotGate &&
    res.ok &&
    plainText.length < 180 &&
    (lowerBody.includes('id="root"') || lowerBody.includes('id="app"') || lowerBody.includes('__next'));

  let status = 'manual_check';
  let summary = '';

  if (isBotGate) {
    status = 'manual_check';
    summary = `${domain} uses browser/anti-bot verification, so automated servers cannot read the page directly. Open the official link below to view the issuer's live record.`;
  } else if (looksLikeEmptySpa) {
    status = 'manual_check';
    summary = `${domain} loads certificate details dynamically in the browser (JavaScript SPA). Open the official link below to view the live record.`;
  } else if (res.ok && matchedIds.length > 0) {
    status = 'issuer_confirmed';
    summary = `Official issuer (${domain}) responded HTTP ${res.status} and confirmed ID match (${matchedIds.join(', ')}).`;
  } else if (res.ok) {
    status = 'reachable';
    summary = `Official issuer (${domain}) responded HTTP ${res.status}. Open the official link below to compare the recipient name with the issuer's live record.`;
  } else {
    status = 'manual_check';
    summary = `Official issuer (${domain}) returned HTTP ${res.status}. Open the link below to verify directly.`;
  }

  return {
    mode: 'external',
    status,
    issuerDomain: domain,
    verificationUrl: finalUrl,
    httpStatus: res.status,
    title,
    description,
    matchedIds,
    hasPdfSignature: Boolean(hasPdfSignature),
    summary,
  };
}
