import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Calendar,
  Circle,
  Hash,
  ImagePlus,
  Italic,
  LayoutTemplate,
  Minus,
  MoveHorizontal,
  PenTool,
  Plus,
  QrCode,
  Save,
  Square,
  Trash2,
  Type,
  User,
  X,
} from 'lucide-react';
import type { CustomFont, FieldType, Template, TemplateField } from '../types';
import { api } from '../lib/api';
import { ensureCustomFontsLoaded, resolveCssFontFamily } from '../lib/templateAsset';

interface CanvasTemplateStudioProps {
  customFonts: CustomFont[];
  onClose: () => void;
  onSaved: (template: Template) => void;
}

type BorderStyle = 'none' | 'classic' | 'modern' | 'minimal';

interface DesignElement {
  id: string;
  kind: 'text' | 'rect' | 'circle' | 'line' | 'image';
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
  // Text props
  text?: string;
  fontFamily?: 'sans' | 'serif' | 'mono';
  fontSizeRatio?: number;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  color?: string;
  align?: 'left' | 'center' | 'right';
  // Shape props
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  opacity?: number;
  // Image props
  imageUrl?: string;
}

const uid = (prefix = 'el') => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

function createStarterElements(): { elements: DesignElement[]; fields: TemplateField[] } {
  const elements: DesignElement[] = [
    {
      id: uid('txt'),
      kind: 'text',
      x: 0.15,
      y: 0.14,
      width: 0.7,
      height: 0.08,
      text: 'CERTIFICATE OF ACHIEVEMENT',
      fontFamily: 'serif',
      fontSizeRatio: 0.036,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: '#1E293B',
      align: 'center',
    },
    {
      id: uid('txt'),
      kind: 'text',
      x: 0.2,
      y: 0.25,
      width: 0.6,
      height: 0.045,
      text: 'THIS CERTIFICATE IS PROUDLY PRESENTED TO',
      fontFamily: 'sans',
      fontSizeRatio: 0.015,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: '#64748B',
      align: 'center',
    },
    {
      id: uid('line'),
      kind: 'line',
      x: 0.2,
      y: 0.50,
      width: 0.6,
      height: 0.01,
      fill: '#CBD5E1',
      strokeWidth: 2,
      opacity: 1,
    },
    {
      id: uid('txt'),
      kind: 'text',
      x: 0.16,
      y: 0.53,
      width: 0.68,
      height: 0.055,
      text: 'for successfully completing the program and demonstrating excellence in',
      fontFamily: 'sans',
      fontSizeRatio: 0.016,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: '#475569',
      align: 'center',
    },
  ];

  const fields: TemplateField[] = [
    {
      id: uid('fld'),
      type: 'recipient_name',
      key: 'recipient_name',
      label: 'Recipient Name',
      x: 0.15,
      y: 0.38,
      width: 0.7,
      height: 0.1,
      fontFamily: 'serif',
      fontSizeRatio: 0.046,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: '#0F172A',
      align: 'center',
    },
    {
      id: uid('fld'),
      type: 'custom',
      key: 'course_name',
      label: 'Course / Program',
      x: 0.18,
      y: 0.60,
      width: 0.64,
      height: 0.065,
      fontFamily: 'sans',
      fontSizeRatio: 0.025,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: '#1A73E8',
      align: 'center',
    },
    {
      id: uid('fld'),
      type: 'issue_date',
      key: 'issue_date',
      label: 'Issue Date',
      x: 0.1,
      y: 0.79,
      width: 0.22,
      height: 0.05,
      fontFamily: 'sans',
      fontSizeRatio: 0.017,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: '#334155',
      align: 'center',
      dateFormat: 'MMMM D, YYYY',
    },
    {
      id: uid('fld'),
      type: 'qr_code',
      key: 'qr_code',
      label: 'QR Code',
      x: 0.455,
      y: 0.73,
      width: 0.09,
      height: 0.127,
      fontFamily: 'sans',
      fontSizeRatio: 0.015,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: '#000000',
      align: 'center',
      qrBackground: 'white',
    },
    {
      id: uid('fld'),
      type: 'signature',
      key: 'signature',
      label: 'Signature',
      x: 0.68,
      y: 0.74,
      width: 0.22,
      height: 0.1,
      fontFamily: 'serif',
      fontSizeRatio: 0.024,
      fontWeight: 'normal',
      fontStyle: 'italic',
      color: '#1E293B',
      align: 'center',
    },
    {
      id: uid('fld'),
      type: 'certificate_id',
      key: 'certificate_id',
      label: 'Certificate ID',
      x: 0.3,
      y: 0.89,
      width: 0.4,
      height: 0.04,
      fontFamily: 'mono',
      fontSizeRatio: 0.014,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: '#64748B',
      align: 'center',
    },
  ];

  return { elements, fields };
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

export const CanvasTemplateStudio: React.FC<CanvasTemplateStudioProps> = ({
  customFonts,
  onClose,
  onSaved,
}) => {
  const starter = useRef(createStarterElements());
  const [name, setName] = useState('Custom Certificate Design');
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [borderStyle, setBorderStyle] = useState<BorderStyle>('modern');
  const [borderColor, setBorderColor] = useState('#1A73E8');

  const [elements, setElements] = useState<DesignElement[]>(starter.current.elements);
  const [fields, setFields] = useState<TemplateField[]>(starter.current.fields);
  const [selection, setSelection] = useState<{ kind: 'element' | 'field'; id: string } | null>(null);
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);

  const [demoQrUrl, setDemoQrUrl] = useState('');
  const [snapCenterX, setSnapCenterX] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(840);
  const dragRef = useRef<{
    kind: 'element' | 'field';
    mode: 'move' | 'resize';
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const dimensions =
    orientation === 'portrait' ? { width: 1131, height: 1600 } : { width: 1600, height: 1131 };

  useEffect(() => {
    ensureCustomFontsLoaded(customFonts);
  }, [customFonts]);

  useEffect(() => {
    QRCode.toDataURL(`${window.location.origin}/verify?token=preview`, { width: 220, margin: 1 })
      .then(setDemoQrUrl)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setCanvasWidth(w);
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, [orientation]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      const box = canvasRef.current?.getBoundingClientRect();
      if (!drag || !box || box.width === 0 || box.height === 0) return;

      const dx = (e.clientX - drag.startX) / box.width;
      const dy = (e.clientY - drag.startY) / box.height;

      const applyDrag = <T extends { id: string; x: number; y: number; width: number; height: number }>(
        item: T
      ): T => {
        if (item.id !== drag.id) return item;
        if (drag.mode === 'move') {
          let nextX = Math.max(0, Math.min(1 - item.width, drag.origX + dx));
          const nextY = Math.max(0, Math.min(1 - item.height, drag.origY + dy));
          const centerX = nextX + item.width / 2;
          if (Math.abs(centerX - 0.5) < 0.012) {
            nextX = 0.5 - item.width / 2;
            setSnapCenterX(true);
          } else {
            setSnapCenterX(false);
          }
          return { ...item, x: Number(nextX.toFixed(4)), y: Number(nextY.toFixed(4)) };
        }
        const nextW = Math.max(0.03, Math.min(1 - item.x, drag.origW + dx));
        const nextH = Math.max(0.01, Math.min(1 - item.y, drag.origH + dy));
        return { ...item, width: Number(nextW.toFixed(4)), height: Number(nextH.toFixed(4)) };
      };

      if (drag.kind === 'element') {
        setElements((prev) => prev.map(applyDrag));
      } else {
        setFields((prev) => prev.map(applyDrag));
      }
    };

    const onUp = () => {
      dragRef.current = null;
      setSnapCenterX(false);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const addElement = (kind: DesignElement['kind'], extra: Partial<DesignElement> = {}) => {
    const id = uid(kind);
    const defaults: Record<DesignElement['kind'], Partial<DesignElement>> = {
      text: {
        x: 0.25,
        y: 0.3,
        width: 0.5,
        height: 0.06,
        text: 'Double-click to edit',
        fontFamily: 'sans',
        fontSizeRatio: 0.022,
        fontWeight: 'bold',
        fontStyle: 'normal',
        color: '#1E293B',
        align: 'center',
      },
      rect: {
        x: 0.15,
        y: 0.2,
        width: 0.3,
        height: 0.15,
        fill: '#E8F0FE',
        stroke: '#1A73E8',
        strokeWidth: 2,
        borderRadius: 12,
        opacity: 1,
      },
      circle: {
        x: 0.43,
        y: 0.1,
        width: 0.09,
        height: orientation === 'portrait' ? 0.064 : 0.127,
        fill: '#1A73E8',
        stroke: '#1557B0',
        strokeWidth: 2,
        opacity: 0.9,
      },
      line: {
        x: 0.25,
        y: 0.5,
        width: 0.5,
        height: 0.012,
        fill: '#1A73E8',
        strokeWidth: 3,
        opacity: 1,
      },
      image: {
        x: 0.08,
        y: 0.08,
        width: 0.14,
        height: 0.12,
        opacity: 1,
      },
    };
    const next: DesignElement = {
      id,
      kind,
      x: 0.2,
      y: 0.2,
      width: 0.3,
      height: 0.1,
      ...defaults[kind],
      ...extra,
    };
    setElements((prev) => [...prev, next]);
    setSelection({ kind: 'element', id });
  };

  const handleImageUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        addElement('image', { imageUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const addDynamicField = (type: FieldType) => {
    const id = uid('fld');
    const count = fields.length;
    const map: Partial<Record<FieldType, Partial<TemplateField>>> = {
      recipient_name: {
        key: 'recipient_name',
        label: 'Recipient Name',
        x: 0.15,
        y: 0.4,
        width: 0.7,
        height: 0.1,
        fontFamily: 'serif',
        fontSizeRatio: 0.044,
        fontWeight: 'bold',
      },
      custom: {
        key: `custom_${count + 1}`,
        label: `Custom Field ${count + 1}`,
        x: 0.2,
        y: 0.58,
        width: 0.6,
        height: 0.065,
        fontFamily: 'sans',
        fontSizeRatio: 0.024,
        fontWeight: 'normal',
      },
      issue_date: {
        key: 'issue_date',
        label: 'Issue Date',
        x: 0.1,
        y: 0.78,
        width: 0.22,
        height: 0.05,
        fontSizeRatio: 0.017,
        dateFormat: 'MMMM D, YYYY',
      },
      certificate_id: {
        key: 'certificate_id',
        label: 'Certificate ID',
        x: 0.3,
        y: 0.89,
        width: 0.4,
        height: 0.04,
        fontFamily: 'mono',
        fontSizeRatio: 0.015,
        fontWeight: 'bold',
      },
      qr_code: {
        key: 'qr_code',
        label: 'QR Code',
        x: 0.45,
        y: 0.74,
        width: 0.1,
        height: 0.13,
        qrBackground: 'white',
      },
      signature: {
        key: `signature_${count + 1}`,
        label: 'Signature',
        x: 0.68,
        y: 0.74,
        width: 0.22,
        height: 0.1,
        fontFamily: 'serif',
        fontStyle: 'italic',
        fontSizeRatio: 0.024,
      },
      static_text: {
        key: `text_${count + 1}`,
        label: 'Static Text',
        staticText: 'Text',
        x: 0.25,
        y: 0.3,
        width: 0.5,
        height: 0.06,
      },
    };

    const f: TemplateField = {
      id,
      type,
      key: type,
      label: 'Field',
      x: 0.25,
      y: 0.4,
      width: 0.5,
      height: 0.07,
      fontFamily: 'sans',
      fontSizeRatio: 0.024,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: '#1E293B',
      align: 'center',
      ...map[type],
    };
    setFields((prev) => [...prev, f]);
    setSelection({ kind: 'field', id });
  };

  const selectedElement =
    selection?.kind === 'element' ? elements.find((e) => e.id === selection.id) || null : null;
  const selectedField =
    selection?.kind === 'field' ? fields.find((f) => f.id === selection.id) || null : null;

  const updateSelectedElement = (patch: Partial<DesignElement>) => {
    if (!selectedElement) return;
    setElements((prev) => prev.map((e) => (e.id === selectedElement.id ? { ...e, ...patch } : e)));
  };

  const updateSelectedField = (patch: Partial<TemplateField>) => {
    if (!selectedField) return;
    setFields((prev) => prev.map((f) => (f.id === selectedField.id ? { ...f, ...patch } : f)));
  };

  const deleteSelected = () => {
    if (!selection) return;
    if (selection.kind === 'element') {
      setElements((prev) => prev.filter((e) => e.id !== selection.id));
    } else {
      setFields((prev) => prev.filter((f) => f.id !== selection.id));
    }
    setSelection(null);
  };

  const renderCanvasToPngBlob = async (): Promise<Blob> => {
    const W = dimensions.width;
    const H = dimensions.height;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas');

    // Background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, W, H);

    // Borders
    if (borderStyle === 'classic') {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 8;
      ctx.strokeRect(28, 28, W - 56, H - 56);
      ctx.lineWidth = 2;
      ctx.strokeRect(44, 44, W - 88, H - 88);
    } else if (borderStyle === 'modern') {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(30, 30, W - 60, H - 60, 20);
      ctx.stroke();
      ctx.fillStyle = borderColor;
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(220, 0);
      ctx.lineTo(0, 220);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(W, H);
      ctx.lineTo(W - 220, H);
      ctx.lineTo(W, H - 220);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (borderStyle === 'minimal') {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 3;
      ctx.strokeRect(36, 36, W - 72, H - 72);
    }

    // Static design elements
    for (const el of elements) {
      const ex = el.x * W;
      const ey = el.y * H;
      const ew = el.width * W;
      const eh = el.height * H;
      ctx.save();
      ctx.globalAlpha = el.opacity ?? 1;

      if (el.kind === 'rect') {
        ctx.beginPath();
        ctx.roundRect(ex, ey, ew, eh, el.borderRadius || 0);
        if (el.fill) {
          ctx.fillStyle = el.fill;
          ctx.fill();
        }
        if (el.stroke && (el.strokeWidth || 0) > 0) {
          ctx.strokeStyle = el.stroke;
          ctx.lineWidth = el.strokeWidth || 2;
          ctx.stroke();
        }
      } else if (el.kind === 'circle') {
        ctx.beginPath();
        ctx.ellipse(ex + ew / 2, ey + eh / 2, ew / 2, eh / 2, 0, 0, Math.PI * 2);
        if (el.fill) {
          ctx.fillStyle = el.fill;
          ctx.fill();
        }
        if (el.stroke && (el.strokeWidth || 0) > 0) {
          ctx.strokeStyle = el.stroke;
          ctx.lineWidth = el.strokeWidth || 2;
          ctx.stroke();
        }
      } else if (el.kind === 'line') {
        ctx.fillStyle = el.fill || '#94A3B8';
        const thick = Math.max(2, el.strokeWidth || 2);
        ctx.fillRect(ex, ey + eh / 2 - thick / 2, ew, thick);
      } else if (el.kind === 'image' && el.imageUrl) {
        try {
          const img = await loadImg(el.imageUrl);
          ctx.drawImage(img, ex, ey, ew, eh);
        } catch {
          // ignore broken image
        }
      } else if (el.kind === 'text' && el.text) {
        const fontPx = Math.max(10, (el.fontSizeRatio || 0.022) * W);
        const fontMap: Record<string, string> = {
          sans: 'Inter, Arial, sans-serif',
          serif: 'Georgia, "Times New Roman", serif',
          mono: '"Courier New", monospace',
        };
        ctx.font = `${el.fontStyle || 'normal'} ${el.fontWeight || 'normal'} ${fontPx}px ${
          fontMap[el.fontFamily || 'sans']
        }`;
        ctx.fillStyle = el.color || '#1E293B';
        ctx.textBaseline = 'middle';
        ctx.textAlign = el.align || 'center';
        const anchorX =
          el.align === 'left' ? ex + 4 : el.align === 'right' ? ex + ew - 4 : ex + ew / 2;
        ctx.fillText(el.text, anchorX, ey + eh / 2, ew - 8);
      }
      ctx.restore();
    }

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export canvas PNG'));
      }, 'image/png');
    });
  };

  const handleSave = async () => {
    setError(null);
    if (!name.trim()) {
      setError('Please enter a template name.');
      return;
    }
    setSaving(true);
    try {
      const pngBlob = await renderCanvasToPngBlob();
      const file = new File([pngBlob], `${name.trim().replace(/[^a-z0-9_-]+/gi, '_')}.png`, {
        type: 'image/png',
      });
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('width', String(dimensions.width));
      fd.append('height', String(dimensions.height));
      fd.append('fields', JSON.stringify(fields));
      fd.append('templateFile', file);
      fd.append('renderImage', pngBlob, 'canvas-render.png');

      const saved = await api.templates.create(fd);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save custom canvas template');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/75 backdrop-blur-xs">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E8F0FE] text-[#1A73E8]">
            <LayoutTemplate className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Blank Canvas Studio</h2>
            <p className="text-[11px] text-slate-500">
              Full control: customize background, borders, shapes, logos, text &amp; dynamic fields
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-slate-200 px-4 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="gemini-btn inline-flex items-center gap-1.5 rounded-full px-5 py-1.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Template'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between bg-red-50 px-5 py-2 text-sm text-red-700 border-b border-red-200">
          <span>{error}</span>
          <button onClick={() => setError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden bg-slate-100">
        {/* Left Toolbox */}
        <div className="w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-4 space-y-5">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">Template Name *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#1A73E8] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Canvas Size</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['landscape', 'portrait'] as const).map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setOrientation(o)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium capitalize ${
                      orientation === o
                        ? 'border-[#1A73E8] bg-[#E8F0FE] text-[#1967D2]'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Background</label>
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="h-8 w-full cursor-pointer rounded border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Border Color</label>
                <input
                  type="color"
                  value={borderColor}
                  onChange={(e) => setBorderColor(e.target.value)}
                  className="h-8 w-full cursor-pointer rounded border border-slate-300"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Border Style</label>
              <select
                value={borderStyle}
                onChange={(e) => setBorderStyle(e.target.value as BorderStyle)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="modern">Modern Corner Accent</option>
                <option value="classic">Classic Double Frame</option>
                <option value="minimal">Minimal Frame</option>
                <option value="none">No Border</option>
              </select>
            </div>
          </div>

          {/* Design Elements */}
          <div className="border-t border-slate-200 pt-4 space-y-1.5">
            <div className="text-xs font-medium text-slate-500 mb-2">Design Elements</div>
            <button
              type="button"
              onClick={() => addElement('text')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Type className="h-3.5 w-3.5 text-[#1A73E8]" /> Add Text
            </button>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => addElement('rect')}
                className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 py-2 text-[11px] text-slate-700 hover:bg-slate-50"
              >
                <Square className="h-3.5 w-3.5 text-indigo-600" /> Box
              </button>
              <button
                type="button"
                onClick={() => addElement('circle')}
                className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 py-2 text-[11px] text-slate-700 hover:bg-slate-50"
              >
                <Circle className="h-3.5 w-3.5 text-amber-600" /> Seal
              </button>
              <button
                type="button"
                onClick={() => addElement('line')}
                className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 py-2 text-[11px] text-slate-700 hover:bg-slate-50"
              >
                <Minus className="h-3.5 w-3.5 text-slate-600" /> Line
              </button>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:border-[#1A73E8]">
              <ImagePlus className="h-3.5 w-3.5 text-[#1A73E8]" />
              <span>Upload Logo / Image</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImageUpload(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {/* Dynamic Fields */}
          <div className="border-t border-slate-200 pt-4 space-y-1.5">
            <div className="text-xs font-medium text-slate-500 mb-2">Dynamic Fields</div>
            <button
              type="button"
              onClick={() => addDynamicField('recipient_name')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <User className="h-3.5 w-3.5 text-indigo-600" /> Recipient Name
            </button>
            <button
              type="button"
              onClick={() => addDynamicField('custom')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5 text-emerald-600" /> Course / Custom Field
            </button>
            <button
              type="button"
              onClick={() => addDynamicField('issue_date')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Calendar className="h-3.5 w-3.5 text-indigo-600" /> Issue Date
            </button>
            <button
              type="button"
              onClick={() => addDynamicField('signature')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <PenTool className="h-3.5 w-3.5 text-indigo-600" /> Signature
            </button>
            <button
              type="button"
              onClick={() => addDynamicField('qr_code')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <QrCode className="h-3.5 w-3.5 text-indigo-600" /> QR Code
            </button>
            <button
              type="button"
              onClick={() => addDynamicField('certificate_id')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Hash className="h-3.5 w-3.5 text-indigo-600" /> Certificate ID
            </button>
          </div>
        </div>

        {/* Center Live Canvas */}
        <div className="flex-1 overflow-auto p-6 flex items-center justify-center checker-bg">
          <div
            ref={canvasRef}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                setSelection(null);
                setInlineEditId(null);
              }
            }}
            style={{
              aspectRatio: `${dimensions.width} / ${dimensions.height}`,
              maxWidth: '920px',
              width: '100%',
              backgroundColor: bgColor,
            }}
            className="relative shadow-xl ring-1 ring-slate-300 select-none overflow-hidden"
          >
            {/* Visual Border Preview */}
            {borderStyle === 'classic' && (
              <div
                style={{ borderColor }}
                className="pointer-events-none absolute inset-[2%] border-4 p-1.5"
              >
                <div style={{ borderColor }} className="h-full w-full border" />
              </div>
            )}
            {borderStyle === 'modern' && (
              <>
                <div
                  style={{ borderColor }}
                  className="pointer-events-none absolute inset-[2%] rounded-xl border-[3px]"
                />
                <div
                  style={{
                    background: `linear-gradient(135deg, ${borderColor}26 0%, transparent 18%, transparent 82%, ${borderColor}26 100%)`,
                  }}
                  className="pointer-events-none absolute inset-0"
                />
              </>
            )}
            {borderStyle === 'minimal' && (
              <div
                style={{ borderColor }}
                className="pointer-events-none absolute inset-[2.5%] border-2"
              />
            )}

            {snapCenterX && (
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-indigo-500/80 z-30" />
            )}

            {/* Static Design Elements */}
            {elements.map((el) => {
              const isSelected = selection?.kind === 'element' && selection.id === el.id;
              const fontPx = Math.max(8, (el.fontSizeRatio || 0.022) * canvasWidth);
              return (
                <div
                  key={el.id}
                  onDoubleClick={(e) => {
                    if (el.kind === 'text') {
                      e.stopPropagation();
                      setSelection({ kind: 'element', id: el.id });
                      setInlineEditId(el.id);
                    }
                  }}
                  onMouseDown={(e) => {
                    if (inlineEditId === el.id) {
                      e.stopPropagation();
                      return;
                    }
                    e.stopPropagation();
                    setInlineEditId(null);
                    setSelection({ kind: 'element', id: el.id });
                    dragRef.current = {
                      kind: 'element',
                      mode: 'move',
                      id: el.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: el.x,
                      origY: el.y,
                      origW: el.width,
                      origH: el.height,
                    };
                  }}
                  style={{
                    left: `${el.x * 100}%`,
                    top: `${el.y * 100}%`,
                    width: `${el.width * 100}%`,
                    height: `${el.height * 100}%`,
                    opacity: el.opacity ?? 1,
                    ...(el.kind === 'text'
                      ? {
                          fontFamily:
                            el.fontFamily === 'serif'
                              ? 'Georgia, serif'
                              : el.fontFamily === 'mono'
                                ? '"Courier New", monospace'
                                : 'Inter, Arial, sans-serif',
                          fontSize: `${fontPx}px`,
                          fontWeight: el.fontWeight,
                          fontStyle: el.fontStyle,
                          color: el.color,
                          textAlign: el.align,
                        }
                      : {}),
                  }}
                  className={`group absolute flex items-center ${
                    inlineEditId === el.id ? 'cursor-text z-20' : 'cursor-move'
                  } ${isSelected ? 'z-20 ring-2 ring-[#1A73E8]' : 'hover:ring-1 hover:ring-indigo-400'}`}
                >
                  {el.kind === 'rect' && (
                    <div
                      style={{
                        backgroundColor: el.fill,
                        border: el.stroke ? `${el.strokeWidth || 2}px solid ${el.stroke}` : undefined,
                        borderRadius: el.borderRadius || 0,
                      }}
                      className="h-full w-full pointer-events-none"
                    />
                  )}
                  {el.kind === 'circle' && (
                    <div
                      style={{
                        backgroundColor: el.fill,
                        border: el.stroke ? `${el.strokeWidth || 2}px solid ${el.stroke}` : undefined,
                      }}
                      className="h-full w-full rounded-full pointer-events-none"
                    />
                  )}
                  {el.kind === 'line' && (
                    <div
                      style={{
                        backgroundColor: el.fill || '#94A3B8',
                        height: `${Math.max(2, el.strokeWidth || 2)}px`,
                      }}
                      className="w-full pointer-events-none"
                    />
                  )}
                  {el.kind === 'image' && el.imageUrl && (
                    <img
                      src={el.imageUrl}
                      alt="Logo"
                      className="h-full w-full object-contain pointer-events-none"
                    />
                  )}
                  {el.kind === 'text' &&
                    (inlineEditId === el.id ? (
                      <textarea
                        autoFocus
                        value={el.text || ''}
                        onChange={(e) => updateSelectedElement({ text: e.target.value })}
                        onBlur={() => setInlineEditId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setInlineEditId(null);
                        }}
                        style={{ textAlign: el.align }}
                        className="h-full w-full resize-none bg-transparent outline-none p-0 m-0 leading-[1.2]"
                      />
                    ) : (
                      <span
                        className="w-full overflow-hidden whitespace-pre-wrap break-words pointer-events-none px-1"
                        style={{ textAlign: el.align }}
                      >
                        {el.text}
                      </span>
                    ))}

                  {isSelected && inlineEditId !== el.id && (
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          kind: 'element',
                          mode: 'resize',
                          id: el.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: el.x,
                          origY: el.y,
                          origW: el.width,
                          origH: el.height,
                        };
                      }}
                      className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-xs border border-white bg-[#1A73E8] shadow"
                    />
                  )}
                </div>
              );
            })}

            {/* Dynamic Fields */}
            {fields.map((field) => {
              const isSelected = selection?.kind === 'field' && selection.id === field.id;
              const fontSizePx = Math.max(8, (field.fontSizeRatio || 0.03) * canvasWidth);
              return (
                <div
                  key={field.id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setInlineEditId(null);
                    setSelection({ kind: 'field', id: field.id });
                    dragRef.current = {
                      kind: 'field',
                      mode: 'move',
                      id: field.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: field.x,
                      origY: field.y,
                      origW: field.width,
                      origH: field.height,
                    };
                  }}
                  style={{
                    left: `${field.x * 100}%`,
                    top: `${field.y * 100}%`,
                    width: `${field.width * 100}%`,
                    height: `${field.height * 100}%`,
                    fontFamily: resolveCssFontFamily(field),
                    fontSize: `${fontSizePx}px`,
                    fontWeight: field.fontWeight,
                    fontStyle: field.fontStyle,
                    color: field.color,
                    textAlign: field.align,
                    lineHeight: 1.2,
                  }}
                  className={`group absolute flex items-center cursor-move px-1 ${
                    isSelected
                      ? 'z-20 ring-2 ring-indigo-600 bg-indigo-500/10'
                      : 'z-10 ring-1 ring-dashed ring-indigo-300/80 hover:ring-indigo-500'
                  }`}
                >
                  {field.type === 'qr_code' ? (
                    <div className="flex h-full w-full items-center justify-center">
                      {demoQrUrl ? (
                        <img
                          src={demoQrUrl}
                          alt="QR"
                          className="max-h-full max-w-full aspect-square object-contain pointer-events-none"
                        />
                      ) : (
                        <QrCode className="h-8 w-8 text-slate-700" />
                      )}
                    </div>
                  ) : (
                    <span
                      className="w-full overflow-hidden whitespace-pre-wrap break-words pointer-events-none"
                      style={{ textAlign: field.align }}
                    >
                      {field.label}
                    </span>
                  )}

                  {isSelected && (
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          kind: 'field',
                          mode: 'resize',
                          id: field.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: field.x,
                          origY: field.y,
                          origW: field.width,
                          origH: field.height,
                        };
                      }}
                      className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-xs border border-white bg-indigo-600 shadow"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Properties Panel */}
        <div className="w-68 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-4">
          {!selectedElement && !selectedField ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-2">
              <p className="font-medium text-slate-700">Click any item on the canvas</p>
              <p>Drag to move, drag bottom-right corner to resize, or double-click any text to edit inline.</p>
            </div>
          ) : selectedElement ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  {selectedElement.kind} Settings
                </span>
                <button
                  type="button"
                  onClick={deleteSelected}
                  className="rounded p-1 text-red-600 hover:bg-red-50"
                  title="Delete"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => updateSelectedElement({ x: Number((0.5 - selectedElement.width / 2).toFixed(4)) })}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <MoveHorizontal className="h-3.5 w-3.5" /> Center Horizontally
              </button>

              {selectedElement.kind === 'text' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">Text</label>
                    <textarea
                      rows={2}
                      value={selectedElement.text || ''}
                      onChange={(e) => updateSelectedElement({ text: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">Font</label>
                    <select
                      value={selectedElement.fontFamily || 'sans'}
                      onChange={(e) =>
                        updateSelectedElement({ fontFamily: e.target.value as 'sans' | 'serif' | 'mono' })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="sans">Sans-Serif</option>
                      <option value="serif">Serif (Classic)</option>
                      <option value="mono">Monospace</option>
                    </select>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Size</span>
                      <span>{Math.round((selectedElement.fontSizeRatio || 0.022) * 1000)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.01}
                      max={0.08}
                      step={0.002}
                      value={selectedElement.fontSizeRatio || 0.022}
                      onChange={(e) =>
                        updateSelectedElement({ fontSizeRatio: Number(e.target.value) })
                      }
                      className="w-full accent-[#1A73E8]"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedElement({
                            fontWeight: selectedElement.fontWeight === 'bold' ? 'normal' : 'bold',
                          })
                        }
                        className={`rounded p-1.5 border ${
                          selectedElement.fontWeight === 'bold'
                            ? 'bg-[#E8F0FE] border-[#1A73E8] text-[#1967D2]'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        <Bold className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedElement({
                            fontStyle: selectedElement.fontStyle === 'italic' ? 'normal' : 'italic',
                          })
                        }
                        className={`rounded p-1.5 border ${
                          selectedElement.fontStyle === 'italic'
                            ? 'bg-[#E8F0FE] border-[#1A73E8] text-[#1967D2]'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        <Italic className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex gap-1">
                      {(['left', 'center', 'right'] as const).map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => updateSelectedElement({ align: a })}
                          className={`rounded p-1.5 border ${
                            selectedElement.align === a
                              ? 'bg-[#E8F0FE] border-[#1A73E8] text-[#1967D2]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          {a === 'left' ? (
                            <AlignLeft className="h-3.5 w-3.5" />
                          ) : a === 'center' ? (
                            <AlignCenter className="h-3.5 w-3.5" />
                          ) : (
                            <AlignRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">Color</span>
                    <input
                      type="color"
                      value={selectedElement.color || '#1E293B'}
                      onChange={(e) => updateSelectedElement({ color: e.target.value })}
                      className="h-7 w-12 cursor-pointer rounded border border-slate-300"
                    />
                  </div>
                </>
              )}

              {(selectedElement.kind === 'rect' ||
                selectedElement.kind === 'circle' ||
                selectedElement.kind === 'line') && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">Fill Color</span>
                    <input
                      type="color"
                      value={selectedElement.fill || '#1A73E8'}
                      onChange={(e) => updateSelectedElement({ fill: e.target.value })}
                      className="h-7 w-12 cursor-pointer rounded border border-slate-300"
                    />
                  </div>
                  {selectedElement.kind !== 'line' && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-600">Border Color</span>
                      <input
                        type="color"
                        value={selectedElement.stroke || '#1A73E8'}
                        onChange={(e) => updateSelectedElement({ stroke: e.target.value })}
                        className="h-7 w-12 cursor-pointer rounded border border-slate-300"
                      />
                    </div>
                  )}
                  <div>
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Opacity</span>
                      <span>{Math.round((selectedElement.opacity ?? 1) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedElement.opacity ?? 1}
                      onChange={(e) => updateSelectedElement({ opacity: Number(e.target.value) })}
                      className="w-full accent-[#1A73E8]"
                    />
                  </div>
                </>
              )}
            </div>
          ) : (
            selectedField && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    Dynamic Field
                  </span>
                  <button
                    type="button"
                    onClick={deleteSelected}
                    className="rounded p-1 text-red-600 hover:bg-red-50"
                    title="Delete"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">Label</label>
                  <input
                    type="text"
                    value={selectedField.label}
                    onChange={(e) => updateSelectedField({ label: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => updateSelectedField({ x: Number((0.5 - selectedField.width / 2).toFixed(4)) })}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <MoveHorizontal className="h-3.5 w-3.5" /> Center Horizontally
                </button>

                {selectedField.type !== 'qr_code' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Font</label>
                      <select
                        value={selectedField.fontFamily}
                        onChange={(e) =>
                          updateSelectedField({ fontFamily: e.target.value as 'sans' | 'serif' | 'mono' })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        <option value="sans">Sans-Serif</option>
                        <option value="serif">Serif</option>
                        <option value="mono">Monospace</option>
                      </select>
                    </div>
                    <div>
                      <div className="flex justify-between text-xs text-slate-600">
                        <span>Text Size</span>
                        <span>{Math.round(selectedField.fontSizeRatio * 1000)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.01}
                        max={0.08}
                        step={0.002}
                        value={selectedField.fontSizeRatio}
                        onChange={(e) => updateSelectedField({ fontSizeRatio: Number(e.target.value) })}
                        className="w-full accent-[#1A73E8]"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-600">Color</span>
                      <input
                        type="color"
                        value={selectedField.color}
                        onChange={(e) => updateSelectedField({ color: e.target.value })}
                        className="h-7 w-12 cursor-pointer rounded border border-slate-300"
                      />
                    </div>
                  </>
                )}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
