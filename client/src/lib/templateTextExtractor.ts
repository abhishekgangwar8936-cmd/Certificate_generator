import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { TemplateField } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface RawTextBox {
  text: string;
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
  fontSizeRatio: number; // relative to template width
  color?: string;
  fontWeight?: 'normal' | 'bold';
  align?: 'left' | 'center' | 'right';
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load preview image'));
    img.src = src;
  });
}

function median(nums: number[]): number {
  if (nums.length === 0) return 255;
  const sorted = [...nums].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function sampleColorsFromPreview(
  previewUrl: string,
  boxes: RawTextBox[]
): Promise<Array<{ maskColor: string; textColor: string }>> {
  const img = await loadImage(previewUrl);
  const w = Math.min(img.naturalWidth || 1400, 1600);
  const scale = w / (img.naturalWidth || 1400);
  const h = Math.round((img.naturalHeight || 1000) * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return boxes.map(() => ({ maskColor: '#ffffff', textColor: '#111827' }));

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h).data;

  const readPixel = (px: number, py: number) => {
    const cx = Math.max(0, Math.min(w - 1, Math.round(px)));
    const cy = Math.max(0, Math.min(h - 1, Math.round(py)));
    const idx = (cy * w + cx) * 4;
    return [imgData[idx], imgData[idx + 1], imgData[idx + 2]];
  };

  return boxes.map((box) => {
    const bx = box.x * w;
    const by = box.y * h;
    const bw = Math.max(4, box.width * w);
    const bh = Math.max(4, box.height * h);

    // Sample border pixels just outside the text box to match surrounding background
    const bgRs: number[] = [];
    const bgGs: number[] = [];
    const bgBs: number[] = [];
    const pad = 3;

    for (let i = 0; i <= 8; i++) {
      const sx = bx + (bw * i) / 8;
      const top = readPixel(sx, by - pad);
      const bot = readPixel(sx, by + bh + pad);
      bgRs.push(top[0], bot[0]);
      bgGs.push(top[1], bot[1]);
      bgBs.push(top[2], bot[2]);
    }
    const leftMid = readPixel(bx - pad, by + bh / 2);
    const rightMid = readPixel(bx + bw + pad, by + bh / 2);
    bgRs.push(leftMid[0], rightMid[0]);
    bgGs.push(leftMid[1], rightMid[1]);
    bgBs.push(leftMid[2], rightMid[2]);

    const bgR = median(bgRs);
    const bgG = median(bgGs);
    const bgB = median(bgBs);
    const maskColor = rgbToHex(bgR, bgG, bgB);

    // Find pixel inside box with strongest contrast from background -> likely text color
    let bestDist = 0;
    let bestRgb: [number, number, number] = [17, 24, 39];
    const stepX = Math.max(1, Math.floor(bw / 24));
    const stepY = Math.max(1, Math.floor(bh / 10));
    for (let y = by; y < by + bh; y += stepY) {
      for (let x = bx; x < bx + bw; x += stepX) {
        const [r, g, b] = readPixel(x, y);
        const dist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
        if (dist > bestDist) {
          bestDist = dist;
          bestRgb = [r, g, b];
        }
      }
    }

    const textColor = bestDist > 60 ? rgbToHex(...bestRgb) : '#111827';
    return { maskColor, textColor };
  });
}

async function extractFromPdfUrl(fileUrl: string): Promise<RawTextBox[]> {
  const res = await fetch(fileUrl);
  const buf = await res.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const page = await pdf.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  interface Span {
    text: string;
    x: number;
    yTop: number;
    yBaseline: number;
    width: number;
    height: number;
    fontName: string;
  }

  const spans: Span[] = [];
  for (const item of textContent.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const t = pdfjsLib.Util.transform(vp.transform, item.transform);
    const fontH = Math.max(6, Math.hypot(t[2], t[3]) || item.height || 12);
    const xPx = t[4];
    const yBaseline = t[5];
    const yTop = yBaseline - fontH * 0.85;
    const wPx = Math.max(item.width || fontH * 0.5 * item.str.length, 4);

    spans.push({
      text: item.str,
      x: xPx,
      yTop,
      yBaseline,
      width: wPx,
      height: fontH,
      fontName: item.fontName || '',
    });
  }

  // Sort top-to-bottom, then left-to-right and merge spans on same horizontal line
  spans.sort((a, b) => a.yBaseline - b.yBaseline || a.x - b.x);
  const lines: Span[][] = [];
  for (const s of spans) {
    const lastLine = lines[lines.length - 1];
    if (
      lastLine &&
      Math.abs(lastLine[0].yBaseline - s.yBaseline) <= Math.max(lastLine[0].height, s.height) * 0.55 &&
      s.x - (lastLine[lastLine.length - 1].x + lastLine[lastLine.length - 1].width) < s.height * 3.5
    ) {
      lastLine.push(s);
    } else {
      lines.push([s]);
    }
  }

  return lines
    .map((line) => {
      line.sort((a, b) => a.x - b.x);
      let joined = line[0].text;
      for (let i = 1; i < line.length; i++) {
        const gap = line[i].x - (line[i - 1].x + line[i - 1].width);
        joined += (gap > line[i].height * 0.15 ? ' ' : '') + line[i].text;
      }
      const cleanText = joined.replace(/\s+/g, ' ').trim();
      const minX = Math.min(...line.map((s) => s.x));
      const maxX = Math.max(...line.map((s) => s.x + s.width));
      const minY = Math.min(...line.map((s) => s.yTop));
      const maxH = Math.max(...line.map((s) => s.height));

      const padX = maxH * 0.25;
      const padY = maxH * 0.2;
      const boxX = Math.max(0, (minX - padX) / vp.width);
      const boxY = Math.max(0, (minY - padY) / vp.height);
      const boxW = Math.min(1 - boxX, (maxX - minX + padX * 2) / vp.width);
      const boxH = Math.min(1 - boxY, (maxH * 1.35 + padY) / vp.height);

      const centerX = boxX + boxW / 2;
      return {
        text: cleanText,
        x: Number(boxX.toFixed(4)),
        y: Number(boxY.toFixed(4)),
        width: Number(Math.max(0.05, boxW).toFixed(4)),
        height: Number(Math.max(0.025, boxH).toFixed(4)),
        fontSizeRatio: Number((maxH / vp.width).toFixed(4)),
        fontWeight: /bold/i.test(line[0].fontName) ? 'bold' : 'normal',
        align: Math.abs(centerX - 0.5) < 0.08 && boxW > 0.12 ? 'center' : 'left',
      } as RawTextBox;
    })
    .filter((b) => b.text.length > 0);
}

async function extractFromSvgUrl(fileUrl: string, fallbackW: number, fallbackH: number): Promise<RawTextBox[]> {
  const res = await fetch(fileUrl);
  const svgText = await res.text();
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) return [];

  const viewBox = svgEl.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const svgW = (viewBox && viewBox.length === 4 ? viewBox[2] : Number(svgEl.getAttribute('width'))) || fallbackW || 1200;
  const svgH = (viewBox && viewBox.length === 4 ? viewBox[3] : Number(svgEl.getAttribute('height'))) || fallbackH || 850;

  const nodes = Array.from(svgEl.querySelectorAll('text'));
  const out: RawTextBox[] = [];
  for (const el of nodes) {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const x = Number(el.getAttribute('x') || 0);
    const y = Number(el.getAttribute('y') || 0);
    const fontSize = Number(el.getAttribute('font-size') || 24);
    const anchor = el.getAttribute('text-anchor') || 'start';
    const estW = Math.max(fontSize * 0.58 * text.length, fontSize * 2);

    let boxX = x;
    if (anchor === 'middle') boxX = x - estW / 2;
    else if (anchor === 'end') boxX = x - estW;

    const normX = Math.max(0, boxX / svgW);
    const normY = Math.max(0, (y - fontSize * 0.9) / svgH);

    out.push({
      text,
      x: Number(normX.toFixed(4)),
      y: Number(normY.toFixed(4)),
      width: Number(Math.min(1 - normX, estW / svgW).toFixed(4)),
      height: Number(Math.min(1 - normY, (fontSize * 1.4) / svgH).toFixed(4)),
      fontSizeRatio: Number((fontSize / svgW).toFixed(4)),
      color: el.getAttribute('fill') || undefined,
      fontWeight: /bold|600|700/i.test(el.getAttribute('font-weight') || '') ? 'bold' : 'normal',
    });
  }
  return out;
}

async function extractFromImageOcr(previewUrl: string): Promise<RawTextBox[]> {
  const img = await loadImage(previewUrl);
  const w = img.naturalWidth || 1200;
  const h = img.naturalHeight || 850;

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(previewUrl, {}, { blocks: true });
    const lines = (data?.blocks || []).flatMap((b) =>
      (b.paragraphs || []).flatMap((p) => p.lines || [])
    );

    const candidates: Array<RawTextBox & { confidence: number }> = [];
    for (const line of lines) {
      const confidence = typeof line.confidence === 'number' ? line.confidence : 0;
      const text = (line.text || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length < 3 || confidence < 58) continue;

      const compact = text.replace(/\s+/g, '');
      const alnumCount = (compact.match(/[a-zA-Z0-9]/g) || []).length;
      if (alnumCount < 3 || alnumCount / compact.length < 0.55) continue;

      const { x0, y0, x1, y1 } = line.bbox;
      const boxH = Math.max(10, y1 - y0);
      const boxW = Math.max(20, x1 - x0);
      // Skip oversized logo/graphic regions misread as text
      if (boxH / h > 0.14) continue;

      // Use median word height so multi-line or noisy line bboxes don't blow up font size
      const wordHeights = (line.words || [])
        .map((wd) => (wd?.bbox ? wd.bbox.y1 - wd.bbox.y0 : 0))
        .filter((wh) => wh > 4);
      const wordH = wordHeights.length > 0 ? median(wordHeights) : boxH;
      const effectiveFontPx = Math.min(wordH * 0.72, boxH * 0.75);

      const normX = Math.max(0, (x0 - 4) / w);
      const normY = Math.max(0, (y0 - 2) / h);
      const normW = Math.min(1 - normX, (boxW + 8) / w);
      const normH = Math.min(1 - normY, (boxH + 6) / h);
      const centerX = normX + normW / 2;

      candidates.push({
        text,
        x: Number(normX.toFixed(4)),
        y: Number(normY.toFixed(4)),
        width: Number(normW.toFixed(4)),
        height: Number(normH.toFixed(4)),
        fontSizeRatio: Number((effectiveFontPx / w).toFixed(4)),
        fontWeight: effectiveFontPx / w > 0.022 ? 'bold' : 'normal',
        align: Math.abs(centerX - 0.5) < 0.08 && normW > 0.14 ? 'center' : 'left',
        confidence,
      });
    }

    // Remove overlapping duplicate boxes, keeping the higher-confidence one
    candidates.sort((a, b) => b.confidence - a.confidence);
    const deduped: RawTextBox[] = [];
    for (const cand of candidates) {
      const overlaps = deduped.some((kept) => {
        const ix = Math.max(0, Math.min(cand.x + cand.width, kept.x + kept.width) - Math.max(cand.x, kept.x));
        const iy = Math.max(0, Math.min(cand.y + cand.height, kept.y + kept.height) - Math.max(cand.y, kept.y));
        const inter = ix * iy;
        const areaA = cand.width * cand.height;
        const areaB = kept.width * kept.height;
        return inter > 0.45 * Math.min(areaA, areaB);
      });
      if (!overlaps) {
        const { confidence: _c, ...box } = cand;
        deduped.push(box);
      }
    }

    return deduped.sort((a, b) => a.y - b.y || a.x - b.x);
  } finally {
    await worker.terminate();
  }
}

export async function extractEditableFieldsFromTemplate(params: {
  sourceFile?: File | null;
  sourceUrl?: string;
  mimeType: string;
  previewImageUrl: string;
  width: number;
  height: number;
}): Promise<TemplateField[]> {
  const { sourceFile, sourceUrl, mimeType, previewImageUrl, width, height } = params;
  const isPdf = mimeType === 'application/pdf' || sourceFile?.name.toLowerCase().endsWith('.pdf');
  const isSvg = mimeType === 'image/svg+xml' || sourceFile?.name.toLowerCase().endsWith('.svg');

  let rawBoxes: RawTextBox[] = [];
  let blobUrl: string | null = null;

  try {
    let targetUrl = sourceUrl || previewImageUrl;
    if (sourceFile) {
      blobUrl = URL.createObjectURL(sourceFile);
      targetUrl = blobUrl;
    }

    if (isPdf) {
      rawBoxes = await extractFromPdfUrl(targetUrl);
    } else if (isSvg) {
      rawBoxes = await extractFromSvgUrl(targetUrl, width, height);
    }

    // Fallback to OCR if image or scanned PDF with no embedded text layer
    if (rawBoxes.length === 0) {
      rawBoxes = await extractFromImageOcr(previewImageUrl);
    }
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }

  if (rawBoxes.length === 0) {
    return [];
  }

  const sampled = await sampleColorsFromPreview(previewImageUrl, rawBoxes);

  return rawBoxes.map((box, idx) => {
    const colors = sampled[idx] || { maskColor: '#ffffff', textColor: '#111827' };
    return {
      id: `fld-${Math.random().toString(36).slice(2, 9)}`,
      type: 'static_text',
      key: `text_${idx + 1}`,
      label: box.text.slice(0, 32) || `Text ${idx + 1}`,
      staticText: box.text,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      fontFamily: 'sans',
      fontSizeRatio: Math.max(0.008, Math.min(0.055, box.fontSizeRatio)),
      fontWeight: box.fontWeight || 'normal',
      fontStyle: 'normal',
      color: box.color || colors.textColor,
      maskColor: colors.maskColor,
      align: box.align || 'left',
    };
  });
}
