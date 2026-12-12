import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Calendar,
  FileUp,
  Hash,
  ImagePlus,
  Italic,
  Minus,
  MoveHorizontal,
  PenTool,
  Plus,
  QrCode,
  Save,
  Sparkles,
  Star,
  Trash2,
  Type,
  Upload,
  User,
  X,
} from 'lucide-react';
import type { CustomFont, FieldType, Template, TemplateField } from '../types';
import { api } from '../lib/api';
import {
  ensureCustomFontsLoaded,
  processUploadedTemplateFile,
  resolveCssFontFamily,
} from '../lib/templateAsset';
import { extractEditableFieldsFromTemplate } from '../lib/templateTextExtractor';
import { CERTIFICATE_ICONS, getCertificateIconPath } from '../lib/certificateIcons';

interface TemplateDesignerModalProps {
  existingTemplate?: Template | null;
  customFonts: CustomFont[];
  initialAiOpen?: boolean;
  onFontUploaded: (font: CustomFont) => void;
  onClose: () => void;
  onSaved: (template: Template) => void;
}

function createField(type: FieldType, existingCount: number): TemplateField {
  const id = `fld-${Math.random().toString(36).slice(2, 9)}`;
  const base: TemplateField = {
    id,
    type,
    key: type,
    label: 'Field',
    x: 0.25,
    y: 0.42,
    width: 0.5,
    height: 0.08,
    fontFamily: 'serif',
    fontSizeRatio: 0.032,
    fontWeight: 'bold',
    fontStyle: 'normal',
    color: '#0f172a',
    align: 'center',
  };

  switch (type) {
    case 'recipient_name':
      return {
        ...base,
        key: 'recipient_name',
        label: 'Recipient Name',
        x: 0.15,
        y: 0.42,
        width: 0.7,
        height: 0.1,
        fontSizeRatio: 0.042,
      };
    case 'certificate_id':
      return {
        ...base,
        key: 'certificate_id',
        label: 'Certificate ID',
        x: 0.06,
        y: 0.87,
        width: 0.42,
        height: 0.045,
        fontFamily: 'mono',
        fontSizeRatio: 0.014,
        fontWeight: 'bold',
        align: 'left',
      };
    case 'issue_date':
      return {
        ...base,
        key: 'issue_date',
        label: 'Issue Date',
        x: 0.35,
        y: 0.72,
        width: 0.3,
        height: 0.055,
        fontFamily: 'sans',
        fontSizeRatio: 0.02,
        fontWeight: 'normal',
        dateFormat: 'MMMM D, YYYY',
      };
    case 'qr_code':
      return {
        ...base,
        key: 'qr_code',
        label: 'QR Code',
        x: 0.455,
        y: 0.72,
        width: 0.09,
        height: 0.125,
        fontSizeRatio: 0.02,
        qrBackground: 'white',
      };
    case 'signature':
      return {
        ...base,
        key: `signature_${existingCount + 1}`,
        label: 'Signature',
        x: 0.08,
        y: 0.72,
        width: 0.24,
        height: 0.1,
        fontFamily: 'serif',
        fontSizeRatio: 0.026,
        fontWeight: 'normal',
        fontStyle: 'italic',
      };
    case 'static_text':
      return {
        ...base,
        key: `text_${existingCount + 1}`,
        label: 'Editable Text',
        staticText: 'Double-click to edit text',
        x: 0.25,
        y: 0.3,
        width: 0.5,
        height: 0.06,
        fontFamily: 'sans',
        fontSizeRatio: 0.02,
        fontWeight: 'normal',
        maskColor: '#ffffff',
      };
    case 'line':
      return {
        ...base,
        key: `line_${existingCount + 1}`,
        label: 'Divider Line',
        x: 0.25,
        y: 0.5,
        width: 0.5,
        height: 0.025,
        color: '#1E293B',
        strokeWidth: 2,
      };
    case 'icon':
      return {
        ...base,
        key: `icon_${existingCount + 1}`,
        label: 'Badge Icon',
        x: 0.45,
        y: 0.12,
        width: 0.08,
        height: 0.11,
        color: '#1A73E8',
        iconName: 'award',
      };
    case 'image':
      return {
        ...base,
        key: `image_${existingCount + 1}`,
        label: 'Logo / Image',
        x: 0.08,
        y: 0.08,
        width: 0.14,
        height: 0.12,
      };
    case 'custom':
    default:
      return {
        ...base,
        key: `custom_${existingCount + 1}`,
        label: `Custom Field ${existingCount + 1}`,
        x: 0.2,
        y: 0.56,
        width: 0.6,
        height: 0.07,
        fontFamily: 'sans',
        fontSizeRatio: 0.024,
        fontWeight: 'normal',
      };
  }
}

export const TemplateDesignerModal: React.FC<TemplateDesignerModalProps> = ({
  existingTemplate,
  customFonts,
  initialAiOpen = false,
  onFontUploaded,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState(existingTemplate?.name || '');
  const [fields, setFields] = useState<TemplateField[]>(existingTemplate?.fields || []);
  const [selectedId, setSelectedId] = useState<string | null>(
    existingTemplate?.fields?.[0]?.id || null
  );

  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [renderImageBlob, setRenderImageBlob] = useState<Blob | null>(null);
  const [previewBgUrl, setPreviewBgUrl] = useState<string>(
    existingTemplate?.renderImageUrl || existingTemplate?.fileUrl || ''
  );
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: existingTemplate?.width || 1200,
    height: existingTemplate?.height || 850,
  });

  const [demoQrUrl, setDemoQrUrl] = useState('');
  const [snapCenterX, setSnapCenterX] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processingAsset, setProcessingAsset] = useState(false);
  const [extractingText, setExtractingText] = useState(false);
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(Boolean(initialAiOpen));
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiOrientation, setAiOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(800);
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    fieldId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  useEffect(() => {
    ensureCustomFontsLoaded(customFonts);
  }, [customFonts]);

  useEffect(() => {
    QRCode.toDataURL(`${window.location.origin}/verify?token=preview`, {
      width: 220,
      margin: 1,
    })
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
  }, [previewBgUrl]);

  useEffect(() => {
    const handlePointerMove = (e: MouseEvent) => {
      const drag = dragStateRef.current;
      const box = canvasRef.current?.getBoundingClientRect();
      if (!drag || !box || box.width === 0 || box.height === 0) return;

      const dx = (e.clientX - drag.startX) / box.width;
      const dy = (e.clientY - drag.startY) / box.height;

      setFields((prev) =>
        prev.map((f) => {
          if (f.id !== drag.fieldId) return f;
          if (drag.mode === 'move') {
            let nextX = Math.max(0, Math.min(1 - f.width, drag.origX + dx));
            const nextY = Math.max(0, Math.min(1 - f.height, drag.origY + dy));
            const centerX = nextX + f.width / 2;
            if (Math.abs(centerX - 0.5) < 0.012) {
              nextX = 0.5 - f.width / 2;
              setSnapCenterX(true);
            } else {
              setSnapCenterX(false);
            }
            return { ...f, x: Number(nextX.toFixed(4)), y: Number(nextY.toFixed(4)) };
          } else {
            const nextW = Math.max(0.05, Math.min(1 - f.x, drag.origW + dx));
            const nextH = Math.max(0.03, Math.min(1 - f.y, drag.origH + dy));
            return { ...f, width: Number(nextW.toFixed(4)), height: Number(nextH.toFixed(4)) };
          }
        })
      );
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
      setSnapCenterX(false);
    };

    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);
    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseup', handlePointerUp);
    };
  }, []);

  const handleFileChosen = async (file: File) => {
    setError(null);
    setProcessingAsset(true);
    try {
      const asset = await processUploadedTemplateFile(file);
      setTemplateFile(file);
      setRenderImageBlob(asset.renderImageBlob);
      setPreviewBgUrl(asset.previewDataUrl);
      setDimensions({ width: asset.width, height: asset.height });
      if (!name) {
        setName(file.name.replace(/\.[^.]+$/, ''));
      }
      if (!existingTemplate && fields.length === 0) {
        const starter = [
          createField('recipient_name', 0),
          createField('issue_date', 1),
          createField('certificate_id', 2),
          createField('qr_code', 3),
        ];
        setFields(starter);
        setSelectedId(starter[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process file');
    } finally {
      setProcessingAsset(false);
    }
  };

  const handleAddField = (type: FieldType) => {
    const f = createField(type, fields.length);
    setFields((prev) => [...prev, f]);
    setSelectedId(f.id);
  };

  const handleExtractEditableText = async () => {
    if (!previewBgUrl) return;
    setError(null);
    setExtractingText(true);
    try {
      const extracted = await extractEditableFieldsFromTemplate({
        sourceFile: templateFile,
        sourceUrl: existingTemplate?.fileUrl,
        mimeType: templateFile?.type || existingTemplate?.mimeType || 'image/png',
        previewImageUrl: previewBgUrl,
        width: dimensions.width,
        height: dimensions.height,
      });
      if (extracted.length === 0) {
        setError('No readable text blocks detected in this template.');
        return;
      }
      setFields((prev) => {
        const dynamicOnly = prev.filter((f) => f.type !== 'static_text');
        return [...extracted, ...dynamicOnly];
      });
      setSelectedId(extracted[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract editable text');
    } finally {
      setExtractingText(false);
    }
  };

  const handleGenerateAiTemplate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!aiPrompt.trim()) {
      setError('Please describe the template design you want AI to create.');
      return;
    }
    setError(null);
    setAiGenerating(true);
    setProcessingAsset(true);
    try {
      const res = await api.templates.aiGenerate({
        prompt: aiPrompt.trim(),
        orientation: aiOrientation,
      });
      const svgFile = new File([res.svg], 'ai-certificate-template.svg', {
        type: 'image/svg+xml',
      });
      const asset = await processUploadedTemplateFile(svgFile);
      setTemplateFile(svgFile);
      setRenderImageBlob(asset.renderImageBlob);
      setPreviewBgUrl(asset.previewDataUrl);
      setDimensions({ width: asset.width, height: asset.height });
      if (!name.trim() || name.startsWith('AI:')) {
        setName(res.name);
      }
      setFields(res.fields);
      setSelectedId(res.fields[0]?.id || null);
      setAiOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI template generation failed');
    } finally {
      setAiGenerating(false);
      setProcessingAsset(false);
    }
  };

  const updateSelected = (patch: Partial<TemplateField>) => {
    if (!selectedId) return;
    setFields((prev) => prev.map((f) => (f.id === selectedId ? { ...f, ...patch } : f)));
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    setFields((prev) => prev.filter((f) => f.id !== selectedId));
    setSelectedId(null);
  };

  const handleSave = async () => {
    setError(null);
    if (!name.trim()) {
      setError('Please enter a template name.');
      return;
    }
    if (!existingTemplate && !templateFile) {
      setError('Please upload a template image or PDF.');
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('width', String(dimensions.width));
      fd.append('height', String(dimensions.height));
      fd.append('fields', JSON.stringify(fields));

      if (templateFile) fd.append('templateFile', templateFile);
      if (renderImageBlob) fd.append('renderImage', renderImageBlob, 'template-render.png');

      const saved = existingTemplate
        ? await api.templates.update(existingTemplate.id, fd)
        : await api.templates.create(fd);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const selectedField = fields.find((f) => f.id === selectedId) || null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/70 backdrop-blur-xs">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <h2 className="text-base font-semibold text-slate-900">
          {existingTemplate ? `Edit: ${existingTemplate.name}` : 'New Template'}
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || processingAsset}
            onClick={handleSave}
            className="gemini-btn inline-flex items-center gap-1.5 rounded-full px-5 py-1.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save'}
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
        {/* Left Sidebar */}
        <div className="w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-4 space-y-5">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">Template Name *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Workshop Certificate"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setAiOpen(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#D2E3FC] bg-[#E8F0FE] px-3 py-2 text-xs font-semibold text-[#1967D2] hover:bg-[#D2E3FC] transition"
            >
              <Sparkles className="h-4 w-4" />
              Design with AI
            </button>

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:border-indigo-400">
              <FileUp className="h-4 w-4 text-indigo-600" />
              <span>{previewBgUrl ? 'Change File' : 'Upload PNG / JPG / PDF'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileChosen(f);
                }}
              />
            </label>

            {previewBgUrl && (
              <>
                <button
                  type="button"
                  disabled={extractingText || processingAsset}
                  onClick={handleExtractEditableText}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E8F0FE] px-3 py-2 text-xs font-semibold text-[#1967D2] hover:bg-[#D2E3FC] transition disabled:opacity-50"
                >
                  <Sparkles className={`h-3.5 w-3.5 ${extractingText ? 'animate-pulse' : ''}`} />
                  {extractingText ? 'Converting Text...' : 'Make Text Editable'}
                </button>
                {fields.some((f) => f.type === 'static_text') && (
                  <button
                    type="button"
                    onClick={() => {
                      setFields((prev) => prev.filter((f) => f.type !== 'static_text'));
                      setInlineEditId(null);
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 transition"
                  >
                    <X className="h-3.5 w-3.5" />
                    Clear Extracted Text
                  </button>
                )}
              </>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-1.5">
            <div className="text-xs font-medium text-slate-500 mb-2">Add Fields</div>
            <button
              type="button"
              onClick={() => handleAddField('recipient_name')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <User className="h-3.5 w-3.5 text-indigo-600" /> Recipient Name
            </button>
            <button
              type="button"
              onClick={() => handleAddField('issue_date')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Calendar className="h-3.5 w-3.5 text-indigo-600" /> Issue Date
            </button>
            <button
              type="button"
              onClick={() => handleAddField('certificate_id')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Hash className="h-3.5 w-3.5 text-indigo-600" /> Certificate ID
            </button>
            <button
              type="button"
              onClick={() => handleAddField('qr_code')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <QrCode className="h-3.5 w-3.5 text-indigo-600" /> QR Code
            </button>
            <button
              type="button"
              onClick={() => handleAddField('signature')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <PenTool className="h-3.5 w-3.5 text-indigo-600" /> Signature
            </button>
            <button
              type="button"
              onClick={() => handleAddField('static_text')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Type className="h-3.5 w-3.5 text-slate-600" /> Editable Text
            </button>
            <button
              type="button"
              onClick={() => handleAddField('custom')}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5 text-emerald-600" /> Custom Field
            </button>
            <div className="pt-2 text-xs font-medium text-slate-500">Elements &amp; Icons</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleAddField('line')}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Minus className="h-3.5 w-3.5 text-slate-600" /> Line
              </button>
              <button
                type="button"
                onClick={() => handleAddField('icon')}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Star className="h-3.5 w-3.5 text-amber-500" /> Icon
              </button>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:border-[#1A73E8]">
              <ImagePlus className="h-3.5 w-3.5 text-[#1A73E8]" />
              <span>Add Logo / Image</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    const uploaded = await api.templates.uploadAsset(f);
                    const imgField = createField('image', fields.length);
                    imgField.signatureImageUrl = uploaded.url;
                    imgField.label = f.name.replace(/\.[^.]+$/, '') || 'Logo';
                    setFields((prev) => [...prev, imgField]);
                    setSelectedId(imgField.id);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to upload image');
                  }
                }}
              />
            </label>
          </div>
        </div>

        {/* Center Canvas */}
        <div className="flex-1 overflow-auto p-6 flex items-center justify-center checker-bg">
          {!previewBgUrl ? (
            <div className="flex max-w-md w-full flex-col gap-3">
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFileChosen(f);
                }}
                className="flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-white p-10 text-center shadow-sm hover:border-indigo-400"
              >
                <Upload className="h-8 w-8 text-indigo-600 mb-3" />
                <p className="text-sm font-semibold text-slate-900">
                  {processingAsset ? 'Loading template...' : 'Drop your certificate template here'}
                </p>
                <p className="mt-1 text-xs text-slate-500">PNG, JPG, SVG, or PDF</p>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileChosen(f);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#D2E3FC] bg-white px-5 py-3.5 text-sm font-semibold text-[#1967D2] shadow-sm hover:bg-[#E8F0FE] transition"
              >
                <Sparkles className="h-4 w-4" />
                Or Design a Custom Template with AI
              </button>
            </div>
          ) : (
            <div
              ref={canvasRef}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                  setSelectedId(null);
                  setInlineEditId(null);
                }
              }}
              style={{
                aspectRatio: `${dimensions.width} / ${dimensions.height}`,
                maxWidth: '920px',
                width: '100%',
              }}
              className="relative bg-white shadow-xl ring-1 ring-slate-300 select-none overflow-hidden"
            >
              <img
                src={previewBgUrl}
                alt="Template"
                className="h-full w-full object-fill pointer-events-none"
              />

              {snapCenterX && (
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-indigo-500/80 z-20" />
              )}

              {fields.map((field) => {
                const isSelected = field.id === selectedId;
                const fontSizePx = Math.max(8, (field.fontSizeRatio || 0.03) * canvasWidth);

                return (
                  <div
                    key={field.id}
                    onDoubleClick={(e) => {
                      if (field.type === 'static_text') {
                        e.stopPropagation();
                        setSelectedId(field.id);
                        setInlineEditId(field.id);
                      }
                    }}
                    onMouseDown={(e) => {
                      if (inlineEditId === field.id) {
                        e.stopPropagation();
                        return;
                      }
                      e.stopPropagation();
                      setInlineEditId(null);
                      setSelectedId(field.id);
                      dragStateRef.current = {
                        mode: 'move',
                        fieldId: field.id,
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
                      backgroundColor: field.maskColor || undefined,
                      fontFamily: resolveCssFontFamily(field),
                      fontSize: `${fontSizePx}px`,
                      fontWeight: field.fontWeight,
                      fontStyle: field.fontStyle,
                      color: field.color,
                      textAlign: field.align,
                      lineHeight: 1.2,
                    }}
                    className={`group absolute flex items-center px-1 ${
                      inlineEditId === field.id ? 'cursor-text z-20' : 'cursor-move'
                    } ${
                      isSelected
                        ? 'z-10 ring-2 ring-indigo-600 bg-indigo-500/10'
                        : 'ring-1 ring-dashed ring-slate-300/60 hover:ring-indigo-400'
                    }`}
                  >
                    {field.type === 'line' ? (
                      <div className="flex h-full w-full items-center pointer-events-none">
                        <div
                          style={{
                            backgroundColor: field.color || '#1E293B',
                            height: `${Math.max(1, field.strokeWidth || 2)}px`,
                          }}
                          className="w-full"
                        />
                      </div>
                    ) : field.type === 'icon' ? (
                      <div className="flex h-full w-full items-center justify-center pointer-events-none">
                        <svg viewBox="0 0 24 24" className="max-h-full max-w-full h-full w-full">
                          <path
                            d={getCertificateIconPath(field.iconName)}
                            fill={field.color || '#1A73E8'}
                          />
                        </svg>
                      </div>
                    ) : field.type === 'image' ? (
                      <div className="flex h-full w-full items-center justify-center pointer-events-none">
                        {field.signatureImageUrl && (
                          <img
                            src={field.signatureImageUrl}
                            alt={field.label}
                            className="max-h-full max-w-full object-contain pointer-events-none"
                          />
                        )}
                      </div>
                    ) : field.type === 'qr_code' ? (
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
                    ) : field.type === 'signature' && field.signatureImageUrl ? (
                      <div className="flex h-full w-full items-center justify-center">
                        <img
                          src={field.signatureImageUrl}
                          alt="Signature"
                          className="max-h-full max-w-full object-contain pointer-events-none"
                        />
                      </div>
                    ) : field.type === 'static_text' && inlineEditId === field.id ? (
                      <textarea
                        autoFocus
                        value={field.staticText || ''}
                        onChange={(e) => updateSelected({ staticText: e.target.value })}
                        onBlur={() => setInlineEditId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setInlineEditId(null);
                        }}
                        style={{ textAlign: field.align }}
                        className="h-full w-full resize-none bg-transparent outline-none p-0 m-0 leading-[1.2]"
                      />
                    ) : (
                      <span
                        className="w-full overflow-hidden whitespace-pre-wrap break-words pointer-events-none"
                        style={{ textAlign: field.align }}
                      >
                        {field.type === 'static_text'
                          ? field.staticText || field.label
                          : field.label}
                      </span>
                    )}

                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelectedId(field.id);
                        dragStateRef.current = {
                          mode: 'resize',
                          fieldId: field.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: field.x,
                          origY: field.y,
                          origW: field.width,
                          origH: field.height,
                        };
                      }}
                      className={`absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-xs border border-white bg-indigo-600 shadow ${
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Simple Properties Panel */}
        <div className="w-64 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-4">
          {!selectedField ? (
            <p className="text-xs text-slate-500 mt-4 text-center">
              Click any field on the template to move, resize, or style it.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                <span className="text-xs font-semibold text-slate-900">Field Settings</span>
                <button
                  type="button"
                  onClick={deleteSelected}
                  className="rounded p-1 text-red-500 hover:bg-red-50"
                  title="Delete field"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label className="block text-xs text-slate-600">Label</label>
                <input
                  type="text"
                  value={selectedField.label}
                  onChange={(e) => updateSelected({ label: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>

              {selectedField.type !== 'qr_code' &&
                selectedField.type !== 'signature' &&
                selectedField.type !== 'line' &&
                selectedField.type !== 'icon' &&
                selectedField.type !== 'image' && (
                <div>
                  <label className="block text-xs text-slate-600">Field Type</label>
                  <select
                    value={selectedField.type}
                    onChange={(e) => {
                      const nextType = e.target.value as FieldType;
                      const keyMap: Partial<Record<FieldType, string>> = {
                        recipient_name: 'recipient_name',
                        issue_date: 'issue_date',
                        certificate_id: 'certificate_id',
                      };
                      updateSelected({
                        type: nextType,
                        key: keyMap[nextType] || selectedField.key,
                        staticText:
                          nextType === 'static_text'
                            ? selectedField.staticText || selectedField.label
                            : selectedField.staticText,
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  >
                    <option value="static_text">Editable Fixed Text</option>
                    <option value="recipient_name">Recipient Name (Dynamic)</option>
                    <option value="issue_date">Issue Date (Dynamic)</option>
                    <option value="certificate_id">Certificate ID (Auto)</option>
                    <option value="custom">Custom Field (Dynamic)</option>
                  </select>
                </div>
              )}

              {selectedField.type === 'static_text' && (
                <div>
                  <label className="block text-xs text-slate-600">Text Content</label>
                  <textarea
                    rows={2}
                    value={selectedField.staticText || ''}
                    onChange={(e) =>
                      updateSelected({
                        staticText: e.target.value,
                        label: e.target.value.slice(0, 32) || 'Editable Text',
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
              )}

              {selectedField.type === 'custom' && (
                <div>
                  <label className="block text-xs text-slate-600">CSV / Field Key</label>
                  <input
                    type="text"
                    value={selectedField.key}
                    onChange={(e) =>
                      updateSelected({
                        key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
              )}

              {selectedField.type === 'issue_date' && (
                <div>
                  <label className="block text-xs text-slate-600">Date Format</label>
                  <select
                    value={selectedField.dateFormat || 'MMMM D, YYYY'}
                    onChange={(e) =>
                      updateSelected({ dateFormat: e.target.value as TemplateField['dateFormat'] })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  >
                    <option value="MMMM D, YYYY">December 11, 2026</option>
                    <option value="MMM D, YYYY">Dec 11, 2026</option>
                    <option value="YYYY-MM-DD">2026-12-11</option>
                    <option value="DD/MM/YYYY">11/12/2026</option>
                    <option value="MM/DD/YYYY">12/11/2026</option>
                  </select>
                </div>
              )}

              {selectedField.type === 'signature' && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-xs font-medium text-slate-700">Default Signature Image</div>
                  {selectedField.signatureImageUrl ? (
                    <div className="space-y-2">
                      <img
                        src={selectedField.signatureImageUrl}
                        alt="Signature preview"
                        className="h-12 w-full object-contain rounded bg-white border border-slate-200 p-1"
                      />
                      <button
                        type="button"
                        onClick={() => updateSelected({ signatureImageUrl: undefined })}
                        className="w-full rounded border border-red-200 bg-white py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        Remove Image
                      </button>
                    </div>
                  ) : (
                    <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:border-indigo-400">
                      <Upload className="h-3.5 w-3.5 text-indigo-600" />
                      Upload PNG / JPG
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            const uploaded = await api.templates.uploadAsset(f);
                            updateSelected({ signatureImageUrl: uploaded.url });
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Signature upload failed');
                          }
                        }}
                      />
                    </label>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Optional here — you can also draw, type, or upload when issuing.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  updateSelected({ x: Number(((1 - selectedField.width) / 2).toFixed(4)) })
                }
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <MoveHorizontal className="h-3.5 w-3.5 text-indigo-600" /> Center Horizontally
              </button>

              {selectedField.type === 'line' && (
                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Line Thickness</span>
                      <span>{selectedField.strokeWidth || 2}px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={selectedField.strokeWidth || 2}
                      onChange={(e) => updateSelected({ strokeWidth: Number(e.target.value) })}
                      className="w-full accent-[#1A73E8]"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">Line Color</span>
                    <input
                      type="color"
                      value={selectedField.color || '#1E293B'}
                      onChange={(e) => updateSelected({ color: e.target.value })}
                      className="h-7 w-12 cursor-pointer rounded border border-slate-300"
                    />
                  </div>
                </div>
              )}

              {selectedField.type === 'icon' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1.5">Choose Icon</label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {CERTIFICATE_ICONS.map((ic) => (
                        <button
                          key={ic.key}
                          type="button"
                          onClick={() => updateSelected({ iconName: ic.key, label: ic.label })}
                          title={ic.label}
                          className={`flex items-center justify-center rounded-lg border p-2 transition ${
                            (selectedField.iconName || 'award') === ic.key
                              ? 'border-[#1A73E8] bg-[#E8F0FE]'
                              : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <svg viewBox="0 0 24 24" className="h-5 w-5">
                            <path d={ic.path} fill={selectedField.color || '#1A73E8'} />
                          </svg>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">Icon Color</span>
                    <input
                      type="color"
                      value={selectedField.color || '#1A73E8'}
                      onChange={(e) => updateSelected({ color: e.target.value })}
                      className="h-7 w-12 cursor-pointer rounded border border-slate-300"
                    />
                  </div>
                </div>
              )}

              {selectedField.type !== 'qr_code' &&
                selectedField.type !== 'line' &&
                selectedField.type !== 'icon' &&
                selectedField.type !== 'image' && (
                <>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Font</label>
                    <select
                      value={selectedField.fontFamily}
                      onChange={(e) =>
                        updateSelected({ fontFamily: e.target.value as 'sans' | 'serif' | 'mono' })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="serif">Serif (Classic)</option>
                      <option value="sans">Sans-Serif (Clean)</option>
                      <option value="mono">Monospace</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-600 mb-1">
                      <span>Text Size</span>
                      <span>{Math.round(selectedField.fontSizeRatio * 1000)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.008"
                      max="0.09"
                      step="0.002"
                      value={selectedField.fontSizeRatio}
                      onChange={(e) => updateSelected({ fontSizeRatio: Number(e.target.value) })}
                      className="w-full accent-indigo-600"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    <div className="flex gap-1 rounded-lg border border-slate-200 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateSelected({
                            fontWeight: selectedField.fontWeight === 'bold' ? 'normal' : 'bold',
                          })
                        }
                        className={`rounded p-1.5 ${
                          selectedField.fontWeight === 'bold' ? 'bg-indigo-100 text-indigo-700' : 'text-slate-600'
                        }`}
                      >
                        <Bold className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelected({
                            fontStyle: selectedField.fontStyle === 'italic' ? 'normal' : 'italic',
                          })
                        }
                        className={`rounded p-1.5 ${
                          selectedField.fontStyle === 'italic' ? 'bg-indigo-100 text-indigo-700' : 'text-slate-600'
                        }`}
                      >
                        <Italic className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex gap-1 rounded-lg border border-slate-200 p-1">
                      {(['left', 'center', 'right'] as const).map((al) => {
                        const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight;
                        return (
                          <button
                            key={al}
                            type="button"
                            onClick={() => updateSelected({ align: al })}
                            className={`rounded p-1.5 ${
                              selectedField.align === al ? 'bg-indigo-100 text-indigo-700' : 'text-slate-600'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">Color</span>
                    <input
                      type="color"
                      value={selectedField.color}
                      onChange={(e) => updateSelected({ color: e.target.value })}
                      className="h-8 w-12 cursor-pointer rounded border border-slate-300"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">Cover Original Text</span>
                    <div className="flex items-center gap-1.5">
                      {selectedField.maskColor ? (
                        <>
                          <input
                            type="color"
                            value={selectedField.maskColor}
                            onChange={(e) => updateSelected({ maskColor: e.target.value })}
                            className="h-7 w-10 cursor-pointer rounded border border-slate-300"
                            title="Background mask color"
                          />
                          <button
                            type="button"
                            onClick={() => updateSelected({ maskColor: undefined })}
                            className="text-[11px] text-red-600 hover:underline"
                          >
                            Off
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => updateSelected({ maskColor: '#ffffff' })}
                          className="rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Enable Mask
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* AI Template Designer Modal */}
      {aiOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleGenerateAiTemplate}
            className="w-full max-w-lg rounded-3xl border border-[#E1E5EA] bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F0FE] text-[#1A73E8]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Design Template with AI</h3>
                  <p className="text-xs text-slate-500">
                    Describe your certificate style — AI generates the design &amp; editable fields.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Describe the certificate you want
              </label>
              <textarea
                rows={3}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="e.g. Modern blue & purple certificate of completion for Generative AI Bootcamp by Google Developers Club"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1A73E8] focus:outline-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-slate-500">Quick styles</span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Modern Tech Workshop in Blue & Purple',
                  'Royal Dark & Gold Excellence Award',
                  'Classic Ivory & Navy University Honor',
                  'Emerald Sustainability Internship Certificate',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAiPrompt(preset)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:border-[#1A73E8] hover:bg-[#E8F0FE] hover:text-[#1967D2] transition"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Orientation</label>
              <div className="grid grid-cols-2 gap-2">
                {(['landscape', 'portrait'] as const).map((orient) => (
                  <button
                    key={orient}
                    type="button"
                    onClick={() => setAiOrientation(orient)}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium capitalize transition ${
                      aiOrientation === orient
                        ? 'border-[#1A73E8] bg-[#E8F0FE] text-[#1967D2]'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {orient}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className="rounded-full border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={aiGenerating}
                className="gemini-btn inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold text-white shadow-xs transition disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {aiGenerating ? 'Designing...' : 'Generate Template'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
