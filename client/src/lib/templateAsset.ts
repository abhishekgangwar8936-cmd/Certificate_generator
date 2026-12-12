import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import QRCode from 'qrcode';
import type { Certificate, CustomFont, Template, TemplateField } from '../types';
import { formatDisplayDate } from './dateFormat';
import { getCertificateIconPath } from './certificateIcons';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ProcessedTemplateAsset {
  width: number;
  height: number;
  previewDataUrl: string;
  renderImageBlob: Blob | null;
}

export async function processUploadedTemplateFile(file: File): Promise<ProcessedTemplateAsset> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    // Render at crisp high-DPI scale (at least 1800px wide)
    const renderScale = Math.max(2, Math.min(3.5, 1800 / baseViewport.width));
    const renderViewport = page.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(renderViewport.width);
    canvas.height = Math.round(renderViewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create canvas context for PDF preview');

    await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
    const previewDataUrl = canvas.toDataURL('image/png');
    const renderImageBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    );

    return {
      width: Math.round(baseViewport.width),
      height: Math.round(baseViewport.height),
      previewDataUrl,
      renderImageBlob,
    };
  }

  // Image (PNG, JPG, WebP, SVG)
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const natW = img.naturalWidth || 1600;
    const natH = img.naturalHeight || 1131;

    const needsRasterization =
      file.type === 'image/svg+xml' ||
      file.type === 'image/webp' ||
      file.name.toLowerCase().endsWith('.svg') ||
      file.name.toLowerCase().endsWith('.webp');

    let renderImageBlob: Blob | null = null;
    let previewDataUrl = objectUrl;

    if (needsRasterization) {
      const targetWidth = Math.max(natW, 1800);
      const scale = targetWidth / natW;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(natW * scale);
      canvas.height = Math.round(natH * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        previewDataUrl = canvas.toDataURL('image/png');
        renderImageBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/png')
        );
      }
    } else {
      // Read as data URL for immediate preview before upload
      previewDataUrl = await fileToDataUrl(file);
    }

    return {
      width: natW,
      height: natH,
      previewDataUrl,
      renderImageBlob,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load template image'));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

const loadedFontFaces = new Set<string>();

export async function ensureCustomFontsLoaded(fonts: CustomFont[]) {
  for (const font of fonts) {
    if (loadedFontFaces.has(font.id)) continue;
    try {
      const face = new FontFace(`custom_${font.id}`, `url(${font.url})`);
      const loaded = await face.load();
      document.fonts.add(loaded);
      loadedFontFaces.add(font.id);
    } catch {
      // ignore unloadable font
    }
  }
}

export function resolveCssFontFamily(field: TemplateField): string {
  if (field.customFontId) {
    return `"custom_${field.customFontId}", sans-serif`;
  }
  switch (field.fontFamily) {
    case 'serif':
      return '"Times New Roman", Georgia, serif';
    case 'mono':
      return '"Courier New", ui-monospace, monospace';
    case 'sans':
    default:
      return 'Helvetica, Arial, ui-sans-serif, sans-serif';
  }
}

export function resolvePreviewFieldValue(
  field: TemplateField,
  values: {
    certificateId?: string;
    recipientName?: string;
    issueDate?: string;
    fields?: Record<string, string>;
  }
): string {
  if (field.type === 'certificate_id') {
    const rawId = values.certificateId || 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX';
    return rawId.toUpperCase().startsWith('CERTIFICATE NO:')
      ? rawId
      : `CERTIFICATE NO: ${rawId}`;
  }
  if (field.type === 'recipient_name') {
    return values.recipientName || '';
  }
  if (field.type === 'issue_date') {
    return formatDisplayDate(values.issueDate, field.dateFormat || 'MMMM D, YYYY');
  }
  if (field.type === 'static_text') {
    return field.staticText || field.label || '';
  }
  return values.fields?.[field.key] ?? '';
}

export async function downloadCertificateAsPng(
  template: Template,
  certificate: Certificate,
  customFonts: CustomFont[] = []
) {
  await ensureCustomFontsLoaded(customFonts);
  const bgUrl = template.renderImageUrl || template.fileUrl;
  const bgImg = await loadImage(bgUrl);

  const exportWidth = Math.max(template.width || bgImg.naturalWidth || 1600, 1800);
  const scale = exportWidth / (template.width || bgImg.naturalWidth || 1600);
  const exportHeight = Math.round((template.height || bgImg.naturalHeight || 1131) * scale);

  const canvas = document.createElement('canvas');
  canvas.width = exportWidth;
  canvas.height = exportHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.drawImage(bgImg, 0, 0, exportWidth, exportHeight);

  const verificationUrl =
    certificate.verificationUrl ||
    `${window.location.origin}/verify?token=${encodeURIComponent(certificate.token)}`;

  for (const field of template.fields) {
    const boxX = field.x * exportWidth;
    const boxY = field.y * exportHeight;
    const boxW = field.width * exportWidth;
    const boxH = field.height * exportHeight;

    if (field.type === 'line') {
      const thick = Math.max(1, (field.strokeWidth || 2) * (exportWidth / 1200));
      ctx.fillStyle = field.color || '#1E293B';
      ctx.fillRect(boxX, boxY + boxH / 2 - thick / 2, boxW, thick);
      continue;
    }

    if (field.type === 'icon') {
      const size = Math.min(boxW, boxH);
      const scale = size / 24;
      const drawX = boxX + (boxW - size) / 2;
      const drawY = boxY + (boxH - size) / 2;
      ctx.save();
      ctx.translate(drawX, drawY);
      ctx.scale(scale, scale);
      ctx.fillStyle = field.color || '#1A73E8';
      ctx.fill(new Path2D(getCertificateIconPath(field.iconName)));
      ctx.restore();
      continue;
    }

    if (field.type === 'image') {
      const imgSource = String(field.signatureImageUrl || '').trim();
      if (imgSource) {
        try {
          const imgEl = await loadImage(imgSource);
          const scale = Math.min(boxW / imgEl.naturalWidth, boxH / imgEl.naturalHeight);
          const drawW = imgEl.naturalWidth * scale;
          const drawH = imgEl.naturalHeight * scale;
          ctx.drawImage(
            imgEl,
            boxX + (boxW - drawW) / 2,
            boxY + (boxH - drawH) / 2,
            drawW,
            drawH
          );
        } catch {
          // ignore broken image
        }
      }
      continue;
    }

    if (field.type === 'qr_code') {
      const labelFontSize = Math.max(9, Math.min(18, Math.round(exportWidth * 0.011)));
      const labelSpace = labelFontSize * 1.4;
      const qrSize = Math.max(16, Math.min(boxW, boxH - labelSpace));
      const qrX = boxX + (boxW - qrSize) / 2;
      const totalH = qrSize + labelSpace;
      const qrY = boxY + (boxH - totalH) / 2;
      const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
        width: 512,
        margin: 1,
        errorCorrectionLevel: 'L',
        color: {
          dark: field.color || '#0f172a',
          light: field.qrBackground === 'transparent' ? '#00000000' : '#ffffff',
        },
      });
      const qrImg = await loadImage(qrDataUrl);
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
      ctx.font = `600 ${labelFontSize}px Inter, Arial, sans-serif`;
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('Scan this to verify', boxX + boxW / 2, qrY + qrSize + labelFontSize * 0.25);
      continue;
    }

    if (field.type === 'signature') {
      const sigSource = String(certificate.fields?.[field.key] || field.signatureImageUrl || '').trim();
      if (!sigSource) continue;
      if (sigSource.startsWith('/uploads/') || sigSource.startsWith('data:image/')) {
        try {
          const sigImg = await loadImage(sigSource);
          const scale = Math.min(boxW / sigImg.naturalWidth, boxH / sigImg.naturalHeight);
          const drawW = sigImg.naturalWidth * scale;
          const drawH = sigImg.naturalHeight * scale;
          ctx.drawImage(
            sigImg,
            boxX + (boxW - drawW) / 2,
            boxY + (boxH - drawH) / 2,
            drawW,
            drawH
          );
        } catch {
          // ignore broken image
        }
        continue;
      }
      let sigFontSize = Math.max(12, (field.fontSizeRatio || 0.03) * exportWidth);
      const sigFamily = resolveCssFontFamily({ ...field, fontFamily: field.fontFamily || 'serif' });
      ctx.font = `italic ${field.fontWeight || 'normal'} ${sigFontSize}px ${sigFamily}`;
      while (sigFontSize > 12 && ctx.measureText(sigSource).width > boxW) {
        sigFontSize -= 1;
        ctx.font = `italic ${field.fontWeight || 'normal'} ${sigFontSize}px ${sigFamily}`;
      }
      ctx.fillStyle = field.color || '#0f172a';
      ctx.textBaseline = 'middle';
      ctx.textAlign = field.align || 'center';
      const drawX =
        field.align === 'left' ? boxX : field.align === 'right' ? boxX + boxW : boxX + boxW / 2;
      ctx.fillText(sigSource, drawX, boxY + boxH / 2);
      continue;
    }

    const raw = resolvePreviewFieldValue(field, {
      certificateId: certificate.id,
      recipientName: certificate.recipientName,
      issueDate: certificate.issueDate,
      fields: certificate.fields,
    });
    if (field.maskColor) {
      ctx.fillStyle = field.maskColor;
      ctx.fillRect(boxX, boxY, boxW, boxH);
    }
    if (!raw) continue;
    const text = field.uppercase ? raw.toUpperCase() : raw;

    let fontSize = Math.max(10, (field.fontSizeRatio || 0.03) * exportWidth);
    const fontStyle = field.fontStyle === 'italic' ? 'italic' : 'normal';
    const fontWeight = field.fontWeight === 'bold' ? 'bold' : 'normal';
    const fontFamily = resolveCssFontFamily(field);

    const wrapLines = (sz: number) => {
      ctx.font = `${fontStyle} ${fontWeight} ${sz}px ${fontFamily}`;
      const paragraphs = text.split(/\r?\n/);
      const out: string[] = [];
      for (const p of paragraphs) {
        const words = p.split(/\s+/).filter(Boolean);
        if (words.length === 0) {
          out.push('');
          continue;
        }
        let line = words[0];
        for (let i = 1; i < words.length; i++) {
          const cand = `${line} ${words[i]}`;
          if (ctx.measureText(cand).width <= boxW) {
            line = cand;
          } else {
            out.push(line);
            line = words[i];
          }
        }
        out.push(line);
      }
      return out;
    };

    let lines = wrapLines(fontSize);
    while (
      fontSize > 10 &&
      (lines.some((l) => ctx.measureText(l).width > boxW) ||
        lines.length * fontSize * 1.2 > boxH * 1.15)
    ) {
      fontSize -= 1;
      lines = wrapLines(fontSize);
    }

    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = field.color || '#111827';
    ctx.textBaseline = 'middle';
    ctx.textAlign = field.align || 'center';

    const lineHeight = fontSize * 1.2;
    const totalH = lines.length * lineHeight;
    const startY = boxY + boxH / 2 - totalH / 2 + lineHeight / 2;
    const drawX =
      field.align === 'left' ? boxX : field.align === 'right' ? boxX + boxW : boxX + boxW / 2;

    lines.forEach((line, idx) => {
      ctx.fillText(line, drawX, startY + idx * lineHeight);
    });
  }

  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  const safeName = certificate.recipientName.replace(/[^a-z0-9_-]+/gi, '_') || certificate.id;
  a.href = dataUrl;
  a.download = `${safeName}-${certificate.id}.png`;
  a.click();
}
