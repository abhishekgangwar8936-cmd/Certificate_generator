import crypto from 'node:crypto';

const DEFAULT_FONT_BY_FIELD = {
  recipient_name: 'sans',
  custom: 'sans',
  issue_date: 'sans',
  certificate_id: 'mono',
  signature: 'sans',
  qr_code: 'sans',
  static_text: 'sans',
};

function clamp(num, min, max) {
  const n = Number(num);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSvg(rawSvg, width, height) {
  let svg = String(rawSvg || '').trim();
  // Strip markdown code fences if present
  svg = svg.replace(/^```(?:svg|xml)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const match = svg.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) return null;
  svg = match[0];

  // Remove dangerous or canvas-tainting tags/attributes
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*["']\s*https?:\/\/[^"']*["']/gi, '')
    .replace(/@import\s+[^;]+;/gi, '');

  // Ensure xmlns and dimensions exist
  if (!/xmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, `<svg viewBox="0 0 ${width} ${height}"`);
  }
  if (!/\bwidth\s*=/i.test(svg.slice(0, 220))) {
    svg = svg.replace(/<svg\b/i, `<svg width="${width}" height="${height}"`);
  }
  return svg;
}

function normalizeFields(rawFields, isPortrait) {
  const defaults = buildDefaultFields(isPortrait, '#1A73E8', '#1F2937', '#4B5563');
  if (!Array.isArray(rawFields) || rawFields.length === 0) return defaults;

  const allowedTypes = new Set([
    'recipient_name',
    'certificate_id',
    'issue_date',
    'qr_code',
    'signature',
    'custom',
    'static_text',
  ]);

  const normalized = [];
  for (const item of rawFields.slice(0, 14)) {
    if (!item || typeof item !== 'object') continue;
    let type = item.type;
    if (type === 'course_name' || type === 'issuer_name' || type === 'custom_text') {
      type = 'custom';
    }
    if (!allowedTypes.has(type)) type = 'custom';
    const x = clamp(item.x ?? 0.2, 0.02, 0.92);
    const y = clamp(item.y ?? 0.4, 0.02, 0.92);
    const w = clamp(item.width ?? (type === 'qr_code' ? 0.11 : 0.45), 0.06, 1 - x);
    const h = clamp(item.height ?? (type === 'qr_code' ? (isPortrait ? 0.08 : 0.15) : 0.06), 0.03, 1 - y);
    normalized.push({
      id: `f-${crypto.randomUUID().slice(0, 8)}`,
      type,
      key: String(item.key || (item.type === 'course_name' ? 'course_name' : type)),
      label: String(
        item.label ||
          (item.type === 'course_name'
            ? 'Course / Program'
            : type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
      ),
      x,
      y,
      width: w,
      height: h,
      fontFamily: ['sans', 'serif', 'mono'].includes(item.fontFamily)
        ? item.fontFamily
        : DEFAULT_FONT_BY_FIELD[type] || 'sans',
      fontSizeRatio: clamp(item.fontSizeRatio ?? (type === 'recipient_name' ? 0.045 : 0.022), 0.012, 0.08),
      fontWeight: item.fontWeight === 'normal' ? 'normal' : (type === 'recipient_name' || type === 'certificate_id' ? 'bold' : 'normal'),
      fontStyle: item.fontStyle === 'italic' ? 'italic' : 'normal',
      color: /^#[0-9a-fA-F]{6}$/.test(String(item.color || '')) ? item.color : '#1F2937',
      align: ['left', 'center', 'right'].includes(item.align) ? item.align : 'center',
      uppercase: Boolean(item.uppercase),
      ...(type === 'issue_date' ? { dateFormat: 'MMMM D, YYYY' } : {}),
      ...(type === 'qr_code' ? { qrBackground: 'white' } : {}),
      ...(type === 'static_text' && item.staticText ? { staticText: String(item.staticText).slice(0, 120) } : {}),
    });
  }

  return normalized.length >= 2 ? normalized : defaults;
}

function buildDefaultFields(isPortrait, primary, textColor, mutedColor) {
  if (isPortrait) {
    return [
      {
        id: `f-${crypto.randomUUID().slice(0, 8)}`,
        type: 'recipient_name',
        key: 'recipient_name',
        label: 'Recipient Name',
        x: 0.12,
        y: 0.39,
        width: 0.76,
        height: 0.065,
        fontFamily: 'sans',
        fontSizeRatio: 0.036,
        fontWeight: 'bold',
        fontStyle: 'normal',
        color: textColor,
        align: 'center',
        uppercase: false,
      },
      {
        id: `f-${crypto.randomUUID().slice(0, 8)}`,
        type: 'custom',
        key: 'course_name',
        label: 'Course / Program',
        x: 0.14,
        y: 0.525,
        width: 0.72,
        height: 0.055,
        fontFamily: 'sans',
        fontSizeRatio: 0.021,
        fontWeight: 'bold',
        fontStyle: 'normal',
        color: primary,
        align: 'center',
        uppercase: false,
      },
      {
        id: `f-${crypto.randomUUID().slice(0, 8)}`,
        type: 'issue_date',
        key: 'issue_date',
        label: 'Issue Date',
        x: 0.12,
        y: 0.785,
        width: 0.24,
        height: 0.035,
        fontFamily: 'sans',
        fontSizeRatio: 0.014,
        fontWeight: 'normal',
        fontStyle: 'normal',
        color: textColor,
        align: 'center',
        dateFormat: 'MMMM D, YYYY',
      },
      {
        id: `f-${crypto.randomUUID().slice(0, 8)}`,
        type: 'signature',
        key: 'signature',
        label: 'Authorized Signature',
        x: 0.62,
        y: 0.725,
        width: 0.24,
        height: 0.075,
        fontFamily: 'sans',
        fontSizeRatio: 0.014,
        fontWeight: 'normal',
        fontStyle: 'normal',
        color: textColor,
        align: 'center',
      },
      {
        id: `f-${crypto.randomUUID().slice(0, 8)}`,
        type: 'qr_code',
        key: 'qr_code',
        label: 'Verification QR',
        x: 0.445,
        y: 0.73,
        width: 0.11,
        height: 0.078,
        fontFamily: 'sans',
        fontSizeRatio: 0.012,
        fontWeight: 'normal',
        fontStyle: 'normal',
        color: '#000000',
        align: 'center',
        qrBackground: 'white',
      },
      {
        id: `f-${crypto.randomUUID().slice(0, 8)}`,
        type: 'certificate_id',
        key: 'certificate_id',
        label: 'Certificate Code',
        x: 0.28,
        y: 0.875,
        width: 0.44,
        height: 0.03,
        fontFamily: 'mono',
        fontSizeRatio: 0.012,
        fontWeight: 'bold',
        fontStyle: 'normal',
        color: mutedColor,
        align: 'center',
      },
    ];
  }

  return [
    {
      id: `f-${crypto.randomUUID().slice(0, 8)}`,
      type: 'recipient_name',
      key: 'recipient_name',
      label: 'Recipient Name',
      x: 0.15,
      y: 0.41,
      width: 0.70,
      height: 0.09,
      fontFamily: 'sans',
      fontSizeRatio: 0.048,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: textColor,
      align: 'center',
      uppercase: false,
    },
    {
      id: `f-${crypto.randomUUID().slice(0, 8)}`,
      type: 'custom',
      key: 'course_name',
      label: 'Course / Program',
      x: 0.16,
      y: 0.565,
      width: 0.68,
      height: 0.07,
      fontFamily: 'sans',
      fontSizeRatio: 0.027,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: primary,
      align: 'center',
      uppercase: false,
    },
    {
      id: `f-${crypto.randomUUID().slice(0, 8)}`,
      type: 'issue_date',
      key: 'issue_date',
      label: 'Issue Date',
      x: 0.11,
      y: 0.775,
      width: 0.22,
      height: 0.045,
      fontFamily: 'sans',
      fontSizeRatio: 0.018,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: textColor,
      align: 'center',
      dateFormat: 'MMMM D, YYYY',
    },
    {
      id: `f-${crypto.randomUUID().slice(0, 8)}`,
      type: 'signature',
      key: 'signature',
      label: 'Authorized Signature',
      x: 0.67,
      y: 0.705,
      width: 0.22,
      height: 0.105,
      fontFamily: 'sans',
      fontSizeRatio: 0.018,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: textColor,
      align: 'center',
    },
    {
      id: `f-${crypto.randomUUID().slice(0, 8)}`,
      type: 'qr_code',
      key: 'qr_code',
      label: 'Verification QR',
      x: 0.455,
      y: 0.715,
      width: 0.09,
      height: 0.125,
      fontFamily: 'sans',
      fontSizeRatio: 0.014,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: '#000000',
      align: 'center',
      qrBackground: 'white',
    },
    {
      id: `f-${crypto.randomUUID().slice(0, 8)}`,
      type: 'certificate_id',
      key: 'certificate_id',
      label: 'Certificate Code',
      x: 0.30,
      y: 0.875,
      width: 0.40,
      height: 0.038,
      fontFamily: 'mono',
      fontSizeRatio: 0.015,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: mutedColor,
      align: 'center',
    },
  ];
}

function pickPaletteAndCopy(prompt) {
  const p = String(prompt || '').toLowerCase();

  let palette = {
    name: 'Google Blue & Indigo',
    bg: '#FFFFFF',
    bgAccent: '#F8FAFD',
    primary: '#1A73E8',
    secondary: '#6B4CE6',
    border: '#D2E3FC',
    text: '#1F2937',
    muted: '#5F6368',
    gold: '#E8B931',
    dark: false,
  };

  if (/\b(dark|black|gold|royal|luxury|obsidian|midnight)\b/.test(p)) {
    palette = {
      name: 'Royal Dark & Gold',
      bg: '#0F172A',
      bgAccent: '#1E293B',
      primary: '#F59E0B',
      secondary: '#FDE68A',
      border: '#D97706',
      text: '#F8FAFC',
      muted: '#94A3B8',
      gold: '#F59E0B',
      dark: true,
    };
  } else if (/\b(emerald|green|nature|eco|health|medical|sustain)\b/.test(p)) {
    palette = {
      name: 'Emerald Credential',
      bg: '#FFFFFF',
      bgAccent: '#F0FDF4',
      primary: '#059669',
      secondary: '#0D9488',
      border: '#A7F3D0',
      text: '#0F172A',
      muted: '#475569',
      gold: '#10B981',
      dark: false,
    };
  } else if (/\b(crimson|red|maroon|university|academic|college|degree|convocation)\b/.test(p)) {
    palette = {
      name: 'Academic Crimson & Gold',
      bg: '#FFFDF8',
      bgAccent: '#FEF2F2',
      primary: '#991B1B',
      secondary: '#B45309',
      border: '#FECACA',
      text: '#1C1917',
      muted: '#57534E',
      gold: '#D97706',
      dark: false,
    };
  } else if (/\b(purple|violet|gemini|ai|hackathon|tech|cyber|coding|bootcamp)\b/.test(p)) {
    palette = {
      name: 'Gemini Tech Gradient',
      bg: '#FFFFFF',
      bgAccent: '#F5F3FF',
      primary: '#4F46E5',
      secondary: '#7C3AED',
      border: '#DDD6FE',
      text: '#111827',
      muted: '#4B5563',
      gold: '#6366F1',
      dark: false,
    };
  } else if (/\b(classic|vintage|cream|ivory|traditional|honor|award)\b/.test(p)) {
    palette = {
      name: 'Classic Ivory & Navy',
      bg: '#FCF9F2',
      bgAccent: '#F4EFE4',
      primary: '#1E3A8A',
      secondary: '#B45309',
      border: '#D6C7A9',
      text: '#1E293B',
      muted: '#64748B',
      gold: '#D97706',
      dark: false,
    };
  }

  let heading = 'CERTIFICATE OF ACHIEVEMENT';
  if (/\bparticipation|participated|attendee|webinar|seminar|event\b/.test(p)) {
    heading = 'CERTIFICATE OF PARTICIPATION';
  } else if (/\bcompletion|bootcamp|course|training|workshop\b/.test(p)) {
    heading = 'CERTIFICATE OF COMPLETION';
  } else if (/\binternship|intern\b/.test(p)) {
    heading = 'CERTIFICATE OF INTERNSHIP';
  } else if (/\bhackathon|winner|coding|competition|excellence|merit\b/.test(p)) {
    heading = 'CERTIFICATE OF EXCELLENCE';
  } else if (/\bappreciation|volunteer|thanks|speaker|mentor\b/.test(p)) {
    heading = 'CERTIFICATE OF APPRECIATION';
  }

  // Extract a clean org/brand title if user wrote "for <org>" or "by <org>"
  let orgTag = 'CERTIFY VERIFIED CREDENTIAL';
  const orgMatch = String(prompt || '').match(/(?:\bby|\bfor|\bfrom)\s+([A-Za-z0-9 &.,'-]{2,42})/i);
  if (orgMatch && orgMatch[1]) {
    const cleaned = orgMatch[1].replace(/\b(students?|participants?|template|certificate|design|with|in)\b.*$/i, '').trim();
    if (cleaned.length >= 2) {
      orgTag = cleaned.toUpperCase();
    }
  }

  let subtitle = 'THIS CREDENTIAL IS PROUDLY PRESENTED TO';
  let bodyLine = 'for successfully completing the program and demonstrating outstanding dedication in';
  if (heading.includes('PARTICIPATION')) {
    bodyLine = 'for active participation and valuable contribution in';
  } else if (heading.includes('INTERNSHIP')) {
    bodyLine = 'for successfully completing the internship program in';
  } else if (heading.includes('EXCELLENCE')) {
    bodyLine = 'in recognition of exceptional performance and achievement in';
  } else if (heading.includes('APPRECIATION')) {
    bodyLine = 'in sincere appreciation of outstanding service and support for';
  }

  const shortTopic = String(prompt || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 42);
  const templateName = shortTopic
    ? `AI: ${shortTopic.replace(/\b\w/g, (c) => c.toUpperCase())}`
    : `AI: ${heading}`;

  return { palette, heading, orgTag, subtitle, bodyLine, templateName };
}

function buildProceduralCertificateSvg({ prompt, orientation }) {
  const isPortrait = orientation === 'portrait';
  const width = isPortrait ? 1131 : 1600;
  const height = isPortrait ? 1600 : 1131;
  const { palette, heading, orgTag, subtitle, bodyLine, templateName } = pickPaletteAndCopy(prompt);

  const cx = width / 2;
  const badgeY = isPortrait ? 175 : 135;
  const orgY = isPortrait ? 275 : 225;
  const headingY = isPortrait ? 355 : 295;
  const subtitleY = isPortrait ? 455 : 375;
  const nameLineY = isPortrait ? 720 : 570;
  const bodyY = isPortrait ? 775 : 615;
  const courseLineY = isPortrait ? 945 : 740;

  const footerLineY = Math.round(height * 0.845);
  const leftLineX1 = Math.round(width * 0.11);
  const leftLineX2 = Math.round(width * 0.33);
  const rightLineX1 = Math.round(width * 0.67);
  const rightLineX2 = Math.round(width * 0.89);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.primary}" />
      <stop offset="100%" stop-color="${palette.secondary}" />
    </linearGradient>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.bg}" />
      <stop offset="100%" stop-color="${palette.bgAccent}" />
    </linearGradient>
    <pattern id="subtleGrid" width="48" height="48" patternUnits="userSpaceOnUse">
      <circle cx="24" cy="24" r="1.2" fill="${palette.primary}" fill-opacity="0.08" />
    </pattern>
  </defs>

  <!-- Base background -->
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#bgGrad)" />
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#subtleGrid)" />

  <!-- Decorative corner ribbons -->
  <polygon points="0,0 290,0 0,290" fill="url(#accentGrad)" opacity="0.16" />
  <polygon points="0,0 180,0 0,180" fill="url(#accentGrad)" opacity="0.92" />
  <polygon points="${width},${height} ${width - 290},${height} ${width},${height - 290}" fill="url(#accentGrad)" opacity="0.16" />
  <polygon points="${width},${height} ${width - 180},${height} ${width},${height - 180}" fill="url(#accentGrad)" opacity="0.92" />

  <!-- Top & bottom accent bars -->
  <rect x="36" y="36" width="${width - 72}" height="${height - 72}" rx="18" fill="none" stroke="url(#accentGrad)" stroke-width="5" />
  <rect x="54" y="54" width="${width - 108}" height="${height - 108}" rx="12" fill="none" stroke="${palette.border}" stroke-width="2" />

  <!-- Top Emblem / Seal -->
  <circle cx="${cx}" cy="${badgeY}" r="42" fill="url(#accentGrad)" opacity="0.14" />
  <circle cx="${cx}" cy="${badgeY}" r="30" fill="url(#accentGrad)" />
  <path d="M ${cx - 10} ${badgeY} L ${cx - 3} ${badgeY + 8} L ${cx + 12} ${badgeY - 8}" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />

  <!-- Organization & Title -->
  <text x="${cx}" y="${orgY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${isPortrait ? 20 : 21}" font-weight="700" letter-spacing="5" fill="${palette.primary}">${escapeXml(orgTag)}</text>
  <text x="${cx}" y="${headingY}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${isPortrait ? 44 : 52}" font-weight="700" letter-spacing="2" fill="${palette.text}">${escapeXml(heading)}</text>

  <line x1="${cx - 180}" y1="${headingY + 26}" x2="${cx + 180}" y2="${headingY + 26}" stroke="url(#accentGrad)" stroke-width="3" stroke-linecap="round" />

  <text x="${cx}" y="${subtitleY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="18" font-weight="600" letter-spacing="3" fill="${palette.muted}">${escapeXml(subtitle)}</text>

  <!-- Recipient Name underline guide -->
  <line x1="${Math.round(width * 0.18)}" y1="${nameLineY}" x2="${Math.round(width * 0.82)}" y2="${nameLineY}" stroke="${palette.border}" stroke-width="2" />

  <!-- Body text -->
  <text x="${cx}" y="${bodyY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="20" fill="${palette.muted}">${escapeXml(bodyLine)}</text>

  <!-- Course underline guide -->
  <line x1="${Math.round(width * 0.24)}" y1="${courseLineY}" x2="${Math.round(width * 0.76)}" y2="${courseLineY}" stroke="${palette.border}" stroke-width="1.5" stroke-dasharray="6 6" />

  <!-- Footer guides (Date, QR Label, Signature) -->
  <line x1="${leftLineX1}" y1="${footerLineY}" x2="${leftLineX2}" y2="${footerLineY}" stroke="${palette.muted}" stroke-width="1.5" />
  <text x="${Math.round((leftLineX1 + leftLineX2) / 2)}" y="${footerLineY + 24}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" letter-spacing="2" fill="${palette.muted}">DATE OF ISSUE</text>

  <text x="${cx}" y="${footerLineY + 24}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="700" letter-spacing="2" fill="${palette.muted}">SCAN TO VERIFY</text>

  <line x1="${rightLineX1}" y1="${footerLineY}" x2="${rightLineX2}" y2="${footerLineY}" stroke="${palette.muted}" stroke-width="1.5" />
  <text x="${Math.round((rightLineX1 + rightLineX2) / 2)}" y="${footerLineY + 24}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" letter-spacing="2" fill="${palette.muted}">AUTHORIZED SIGNATURE</text>
</svg>`;

  const fields = buildDefaultFields(isPortrait, palette.primary, palette.text, palette.muted);
  return {
    provider: 'built-in-designer',
    name: templateName,
    width,
    height,
    svg,
    fields,
  };
}

async function generateWithGemini({ prompt, orientation, apiKey }) {
  const isPortrait = orientation === 'portrait';
  const width = isPortrait ? 1131 : 1600;
  const height = isPortrait ? 1600 : 1131;

  const systemInstruction = `You design crisp, publication-grade SVG certificate templates and normalized field coordinates for a certificate generator app.
Return ONLY valid JSON with keys: "name" (short string), "svg" (string), and "fields" (array).
SVG rules:
1. Exact viewBox="0 0 ${width} ${height}" width="${width}" height="${height}".
2. Must be 100% self-contained vector SVG using <defs>, gradients, borders, corner ornaments, seal/badge, static heading, subtle background pattern, and clean underlines for Recipient Name, Course, Date, and Signature.
3. NEVER include <script>, <foreignObject>, external image/font URLs, @import, or event handlers (onload/onclick). Use standard fonts like Georgia, serif, Arial, Helvetica, sans-serif.
4. Leave clear blank space inside the SVG where the dynamic fields will be overlaid:
   - recipient_name (type: "recipient_name", key: "recipient_name", large centered area around y=${isPortrait ? '0.39' : '0.41'})
   - course/program (type: "custom", key: "course_name", label: "Course / Program", centered around y=${isPortrait ? '0.525' : '0.565'})
   - issue_date (type: "issue_date", key: "issue_date", bottom left around x=0.11, y=${isPortrait ? '0.785' : '0.775'})
   - signature (type: "signature", key: "signature", bottom right around x=0.67, y=${isPortrait ? '0.725' : '0.705'})
   - qr_code (type: "qr_code", key: "qr_code", bottom center square around x=0.455, y=${isPortrait ? '0.73' : '0.715'})
   - certificate_id (type: "certificate_id", key: "certificate_id", bottom center around y=0.875)
Fields JSON schema: array of objects with { type, key, label, x, y, width, height, fontFamily ("sans"|"serif"|"mono"), fontSizeRatio, color, align } where x, y, width, height are normalized floats between 0 and 1 matching the blank placeholder areas in your SVG.`;

  const userMessage = `Create a ${orientation} (${width}x${height}) certificate template for this prompt: "${prompt}". Pick colors, typography contrast (ensure field text colors contrast cleanly against the SVG background), and layout styling matching the prompt.`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${systemInstruction}\n\n${userMessage}` }] }],
      generationConfig: {
        temperature: 0.7,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }
  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleanedJson = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleanedJson);
  const svg = sanitizeSvg(parsed?.svg, width, height);
  if (!svg) {
    throw new Error('Gemini returned invalid SVG markup');
  }
  const fields = normalizeFields(parsed?.fields, isPortrait);
  const fallbackName = `AI: ${String(prompt).trim().slice(0, 42)}`;
  return {
    provider: 'gemini-2.5-flash',
    name: String(parsed?.name || fallbackName).slice(0, 80),
    width,
    height,
    svg,
    fields,
  };
}

export async function generateAiCertificateTemplate({ prompt, orientation = 'landscape' }) {
  const safePrompt = String(prompt || '').trim();
  if (!safePrompt) {
    throw new Error('Please describe the certificate template you want to design.');
  }
  const safeOrientation = orientation === 'portrait' ? 'portrait' : 'landscape';

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (apiKey) {
    try {
      return await generateWithGemini({ prompt: safePrompt, orientation: safeOrientation, apiKey });
    } catch (err) {
      console.warn('[AI Template] Gemini fallback to built-in designer:', err.message);
    }
  }

  return buildProceduralCertificateSvg({ prompt: safePrompt, orientation: safeOrientation });
}
