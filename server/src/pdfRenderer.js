import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import { formatDisplayDate } from './dateFormat.js';
import { readStoredFile } from './storage.js';
import { CERTIFICATE_ICON_PATHS } from './certificateIcons.js';

function normalizeQrHexColor(value, fallback) {
  if (!value) return fallback;
  const raw = String(value).trim().toLowerCase();
  if (raw === 'white') return '#ffffff';
  if (raw === 'black') return '#000000';
  if (raw === 'transparent') return '#00000000';
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(raw)) {
    return raw;
  }
  return fallback;
}

function hexToRgbColor(hex) {
  const clean = String(hex || '#111827').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0
  );
}

function resolveStandardFont(fontFamily, fontWeight, fontStyle) {
  const bold = fontWeight === 'bold' || Number(fontWeight) >= 600;
  const italic = fontStyle === 'italic';

  if (fontFamily === 'serif') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (fontFamily === 'mono') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  // sans or fallback
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

function resolveFieldText(field, certificate) {
  const fieldValues = JSON.parse(certificate.fields_json || '{}');
  if (field.type === 'certificate_id') {
    const rawId = String(certificate.id || '');
    return rawId.toUpperCase().startsWith('CERTIFICATE NO:')
      ? rawId
      : `CERTIFICATE NO: ${rawId}`;
  }
  if (field.type === 'recipient_name') {
    return certificate.recipient_name || '';
  }
  if (field.type === 'issue_date') {
    return formatDisplayDate(certificate.issue_date, field.dateFormat || 'MMMM D, YYYY');
  }
  if (field.type === 'static_text') {
    return field.staticText || field.label || '';
  }
  const raw = fieldValues[field.key];
  if (raw !== undefined && raw !== null) return String(raw);
  return '';
}

function wrapTextLines(text, font, fontSize, maxWidth) {
  if (!text) return [];
  const paragraphs = String(text).split(/\r?\n/);
  const lines = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

export async function generateCertificatePdf({ template, certificate, verificationUrl, db }) {
  if (!template) {
    // Clean fallback official credential PDF when original template was deleted
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([842, 595]);
    const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const sans = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const mono = await pdfDoc.embedFont(StandardFonts.Courier);

    page.drawRectangle({
      x: 28,
      y: 28,
      width: 786,
      height: 539,
      borderColor: rgb(0.1, 0.45, 0.91),
      borderWidth: 2,
    });

    const program = certificate.template_name || 'Official Certificate';
    const titleText = 'VERIFIED CERTIFICATE';
    const titleW = sans.widthOfTextAtSize(titleText, 12);
    page.drawText(titleText, { x: (842 - titleW) / 2, y: 495, size: 12, font: sans, color: rgb(0.1, 0.45, 0.91) });

    const progW = serifBold.widthOfTextAtSize(program, 22);
    page.drawText(program, { x: Math.max(60, (842 - progW) / 2), y: 445, size: 22, font: serifBold, color: rgb(0.12, 0.12, 0.12) });

    const recName = certificate.recipient_name || '';
    const recW = serifBold.widthOfTextAtSize(recName, 34);
    page.drawText(recName, { x: Math.max(60, (842 - recW) / 2), y: 345, size: 34, font: serifBold, color: rgb(0.08, 0.08, 0.08) });

    const dateStr = `Issued: ${formatDisplayDate(certificate.issue_date, 'MMMM D, YYYY')}`;
    page.drawText(dateStr, { x: 70, y: 110, size: 12, font: sans, color: rgb(0.3, 0.3, 0.3) });
    page.drawText(`ID: ${certificate.id}`, { x: 70, y: 85, size: 10, font: mono, color: rgb(0.35, 0.35, 0.35) });

    const qrBuf = await QRCode.toBuffer(verificationUrl, { type: 'png', width: 256, margin: 1 });
    const qrImg = await pdfDoc.embedPng(qrBuf);
    page.drawImage(qrImg, { x: 670, y: 70, width: 100, height: 100 });

    pdfDoc.setTitle(`Certificate ${certificate.id} - ${certificate.recipient_name}`);
    pdfDoc.setCreator('Certify');
    return Buffer.from(await pdfDoc.save());
  }

  const fields = JSON.parse(template.fields_json || '[]');
  const isPdfTemplate = template.mime_type === 'application/pdf';

  let pdfDoc;
  let page;

  if (isPdfTemplate) {
    const storedPdf = await readStoredFile(db, 'uploads', template.file_path);
    if (!storedPdf) throw new Error('Template PDF file is missing');
    pdfDoc = await PDFDocument.load(storedPdf.buffer);
    page = pdfDoc.getPages()[0];
  } else {
    pdfDoc = await PDFDocument.create();
    const assetPath = template.render_image_path || template.file_path;
    const storedImg = await readStoredFile(db, 'uploads', assetPath);
    if (!storedImg) throw new Error('Template image file is missing');
    const imgBytes = storedImg.buffer;
    const isJpeg =
      !template.render_image_path &&
      (template.mime_type === 'image/jpeg' || template.mime_type === 'image/jpg');

    const embeddedImg = isJpeg
      ? await pdfDoc.embedJpg(imgBytes)
      : await pdfDoc.embedPng(imgBytes);

    const pageWidth = Number(template.width) || embeddedImg.width;
    const pageHeight = Number(template.height) || embeddedImg.height;
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    page.drawImage(embeddedImg, {
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
    });
  }

  pdfDoc.registerFontkit(fontkit);
  const { width: pageWidth, height: pageHeight } = page.getSize();
  const fontCache = new Map();

  async function getFont(field) {
    if (field.customFontId && db) {
      const cacheKey = `custom:${field.customFontId}`;
      if (fontCache.has(cacheKey)) return fontCache.get(cacheKey);
      const customFont = await db.get('SELECT * FROM custom_fonts WHERE id = ?', [field.customFontId]);
      if (customFont) {
        const storedFont = await readStoredFile(db, 'fonts', customFont.file_path);
        if (storedFont) {
          const embedded = await pdfDoc.embedFont(storedFont.buffer);
          fontCache.set(cacheKey, embedded);
          return embedded;
        }
      }
    }
    const stdName = resolveStandardFont(field.fontFamily, field.fontWeight, field.fontStyle);
    if (fontCache.has(stdName)) return fontCache.get(stdName);
    const embedded = await pdfDoc.embedFont(stdName);
    fontCache.set(stdName, embedded);
    return embedded;
  }

  for (const field of fields) {
    const boxX = (field.x || 0) * pageWidth;
    const boxYTop = (field.y || 0) * pageHeight;
    const boxW = Math.max(10, (field.width || 0.2) * pageWidth);
    const boxH = Math.max(10, (field.height || 0.06) * pageHeight);
    const boxYBottom = pageHeight - boxYTop - boxH;

    if (field.type === 'line') {
      const thick = Math.max(1, Number(field.strokeWidth || 2));
      page.drawRectangle({
        x: boxX,
        y: boxYBottom + boxH / 2 - thick / 2,
        width: boxW,
        height: thick,
        color: hexToRgbColor(field.color || '#1E293B'),
      });
      continue;
    }

    if (field.type === 'icon') {
      const iconPath = CERTIFICATE_ICON_PATHS[field.iconName] || CERTIFICATE_ICON_PATHS.award;
      const size = Math.min(boxW, boxH);
      const scale = size / 24;
      const drawX = boxX + (boxW - size) / 2;
      const drawY = boxYBottom + (boxH + size) / 2;
      page.drawSvgPath(iconPath, {
        x: drawX,
        y: drawY,
        scale,
        color: hexToRgbColor(field.color || '#1A73E8'),
      });
      continue;
    }

    if (field.type === 'image') {
      const imgSource = String(field.signatureImageUrl || '').trim();
      if (!imgSource) continue;
      let imgBytes = null;
      let isJpg = false;
      if (imgSource.startsWith('/uploads/')) {
        const stored = await readStoredFile(db, 'uploads', imgSource);
        if (stored) {
          imgBytes = stored.buffer;
          isJpg = /\.jpe?g$/i.test(imgSource);
        }
      } else if (imgSource.startsWith('data:image/')) {
        const match = imgSource.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
        if (match) {
          imgBytes = Buffer.from(match[2], 'base64');
          isJpg = /jpe?g/i.test(match[1]);
        }
      }
      if (imgBytes) {
        const embedded = isJpg ? await pdfDoc.embedJpg(imgBytes) : await pdfDoc.embedPng(imgBytes);
        const scale = Math.min(boxW / embedded.width, boxH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        page.drawImage(embedded, {
          x: boxX + (boxW - drawW) / 2,
          y: boxYBottom + (boxH - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }
      continue;
    }

    if (field.type === 'qr_code') {
      const labelFontSize = Math.max(6, Math.min(11, pageWidth * 0.0085));
      const labelSpace = labelFontSize * 1.45;
      const qrSize = Math.max(16, Math.min(boxW, boxH - labelSpace));
      const totalH = qrSize + labelSpace;
      const qrX = boxX + (boxW - qrSize) / 2;
      const qrY = boxYBottom + (boxH - totalH) / 2 + labelSpace;

      const qrBuffer = await QRCode.toBuffer(verificationUrl, {
        type: 'png',
        width: 512,
        margin: 1,
        errorCorrectionLevel: 'L',
        color: {
          dark: normalizeQrHexColor(field.color, '#0f172a'),
          light: normalizeQrHexColor(field.qrBackground, '#ffffff'),
        },
      });
      const qrImg = await pdfDoc.embedPng(qrBuffer);
      page.drawImage(qrImg, {
        x: qrX,
        y: qrY,
        width: qrSize,
        height: qrSize,
      });

      const captionFont = await getFont({ fontFamily: 'sans', fontWeight: 'bold', fontStyle: 'normal' });
      const captionText = 'Scan this to verify';
      const captionW = captionFont.widthOfTextAtSize(captionText, labelFontSize);
      page.drawText(captionText, {
        x: boxX + (boxW - captionW) / 2,
        y: qrY - labelFontSize * 1.1,
        size: labelFontSize,
        font: captionFont,
        color: hexToRgbColor('#475569'),
      });
      continue;
    }

    if (field.type === 'signature') {
      const fieldValues = JSON.parse(certificate.fields_json || '{}');
      const sigSource = String(fieldValues[field.key] || field.signatureImageUrl || '').trim();
      if (!sigSource) continue;

      let imgBytes = null;
      let isJpg = false;

      if (sigSource.startsWith('/uploads/')) {
        const storedSig = await readStoredFile(db, 'uploads', sigSource);
        if (storedSig) {
          imgBytes = storedSig.buffer;
          isJpg = /\.jpe?g$/i.test(sigSource);
        }
      } else if (sigSource.startsWith('data:image/')) {
        const match = sigSource.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
        if (match) {
          imgBytes = Buffer.from(match[2], 'base64');
          isJpg = /jpe?g/i.test(match[1]);
        }
      }

      if (imgBytes) {
        const sigImg = isJpg ? await pdfDoc.embedJpg(imgBytes) : await pdfDoc.embedPng(imgBytes);
        const scale = Math.min(boxW / sigImg.width, boxH / sigImg.height);
        const drawW = sigImg.width * scale;
        const drawH = sigImg.height * scale;
        const drawX = boxX + (boxW - drawW) / 2;
        const drawY = boxYBottom + (boxH - drawH) / 2;
        page.drawImage(sigImg, { x: drawX, y: drawY, width: drawW, height: drawH });
        continue;
      }

      // Fallback: draw text signature in italic serif
      const sigFont = await getFont({ ...field, fontFamily: field.fontFamily || 'serif', fontStyle: 'italic' });
      let sigSize = Math.max(8, (field.fontSizeRatio || 0.03) * pageWidth);
      while (sigSize > 8 && sigFont.widthOfTextAtSize(sigSource, sigSize) > boxW) {
        sigSize -= 0.5;
      }
      const textW = sigFont.widthOfTextAtSize(sigSource, sigSize);
      const align = field.align || 'center';
      const drawX = align === 'left' ? boxX : align === 'right' ? boxX + boxW - textW : boxX + (boxW - textW) / 2;
      const ascent = sigFont.heightAtSize(sigSize, { descender: false });
      const drawY = boxYBottom + (boxH - ascent) / 2;
      page.drawText(sigSource, {
        x: drawX,
        y: drawY,
        size: sigSize,
        font: sigFont,
        color: hexToRgbColor(field.color || '#0f172a'),
      });
      continue;
    }

    const rawText = resolveFieldText(field, certificate);
    if (field.maskColor) {
      page.drawRectangle({
        x: boxX,
        y: boxYBottom,
        width: boxW,
        height: boxH,
        color: hexToRgbColor(field.maskColor),
      });
    }
    if (!rawText) continue;

    const text = field.uppercase ? rawText.toUpperCase() : rawText;
    const font = await getFont(field);
    let fontSize = Math.max(6, (field.fontSizeRatio || 0.03) * pageWidth);
    const color = hexToRgbColor(field.color || '#111827');
    const align = field.align || 'center';

    let lines = wrapTextLines(text, font, fontSize, boxW);
    const lineHeightFactor = 1.2;

    // Shrink-to-fit if single-line or overflowing box height/width
    while (
      fontSize > 6 &&
      (lines.some((l) => font.widthOfTextAtSize(l, fontSize) > boxW) ||
        lines.length * fontSize * lineHeightFactor > boxH * 1.15)
    ) {
      fontSize -= 0.5;
      lines = wrapTextLines(text, font, fontSize, boxW);
    }

    const lineHeight = fontSize * lineHeightFactor;
    const totalTextHeight = lines.length * lineHeight;
    const ascent = font.heightAtSize(fontSize, { descender: false });
    const startBaselineY =
      boxYBottom + boxH / 2 + totalTextHeight / 2 - ascent * 0.9;

    lines.forEach((line, idx) => {
      const lineWidth = font.widthOfTextAtSize(line, fontSize);
      let drawX = boxX;
      if (align === 'center') {
        drawX = boxX + (boxW - lineWidth) / 2;
      } else if (align === 'right') {
        drawX = boxX + boxW - lineWidth;
      }
      const drawY = startBaselineY - idx * lineHeight;
      page.drawText(line, {
        x: drawX,
        y: drawY,
        size: fontSize,
        font,
        color,
      });
    });
  }

  pdfDoc.setTitle(`Certificate ${certificate.id} - ${certificate.recipient_name}`);
  pdfDoc.setSubject(`Verifiable Certificate issued to ${certificate.recipient_name}`);
  pdfDoc.setCreator('Certify');

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
