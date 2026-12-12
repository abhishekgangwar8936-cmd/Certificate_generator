import React, { useEffect, useState } from 'react';
import { Download, Edit3, FilePlus2, Layers, LayoutTemplate, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { CustomFont, Template } from '../../types';
import { api } from '../../lib/api';
import { TemplateDesignerModal } from '../../components/TemplateDesignerModal';
import { CanvasTemplateStudio } from '../../components/CanvasTemplateStudio';

export const TemplatesPage: React.FC = () => {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [loading, setLoading] = useState(true);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [designerAiOpen, setDesignerAiOpen] = useState(false);
  const [canvasStudioOpen, setCanvasStudioOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [tpls, fonts] = await Promise.all([api.templates.list(), api.templates.listFonts()]);
      setTemplates(tpls);
      setCustomFonts(fonts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load templates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleDelete = async (tpl: Template) => {
    if (!window.confirm(`Delete template "${tpl.name}"?`)) return;
    setError(null);
    try {
      await api.templates.delete(tpl.id);
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleDownloadTemplate = async (tpl: Template) => {
    setError(null);
    const targetUrl = tpl.fileUrl || tpl.renderImageUrl;
    if (!targetUrl) return;
    try {
      const res = await fetch(targetUrl, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to download template');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const extMatch = (tpl.fileName || targetUrl).match(/\.[a-z0-9]+$/i);
      const safeBase = tpl.name.replace(/[^a-z0-9_-]+/gi, '_') || 'template';
      a.download = extMatch ? `${safeBase}${extMatch[0]}` : tpl.fileName || `${safeBase}.png`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Template download failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Templates</h1>
          <p className="text-sm text-slate-500">
            Upload any certificate image or PDF and place your fields on it.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setCanvasStudioOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-[#DADCE0] bg-white px-4 py-2 text-sm font-semibold text-[#3C4043] hover:bg-[#F1F3F4] transition"
          >
            <LayoutTemplate className="h-4 w-4 text-[#1A73E8]" />
            Blank Canvas
          </button>
          <button
            onClick={() => {
              setEditingTemplate(null);
              setDesignerAiOpen(true);
              setDesignerOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-full border border-[#D2E3FC] bg-[#E8F0FE] px-4 py-2 text-sm font-semibold text-[#1967D2] hover:bg-[#D2E3FC] transition"
          >
            <Sparkles className="h-4 w-4" />
            Design with AI
          </button>
          <button
            onClick={() => {
              setEditingTemplate(null);
              setDesignerAiOpen(false);
              setDesignerOpen(true);
            }}
            className="gemini-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold text-white shadow-xs transition"
          >
            <Plus className="h-4 w-4" />
            New Template
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Loading...</div>
      ) : templates.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-[#DADCE0] bg-white p-12 text-center">
          <Layers className="mx-auto mb-3 h-8 w-8 text-[#1A73E8]" />
          <h2 className="text-base font-semibold text-[#1F1F1F]">No templates yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[#5F6368]">
            Upload any PNG, JPG, SVG, or PDF template to get started.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => setCanvasStudioOpen(true)}
              className="inline-flex items-center gap-2 rounded-full border border-[#DADCE0] bg-white px-5 py-2 text-sm font-semibold text-[#3C4043] hover:bg-[#F1F3F4] transition"
            >
              <LayoutTemplate className="h-4 w-4 text-[#1A73E8]" /> Blank Canvas
            </button>
            <button
              onClick={() => {
                setEditingTemplate(null);
                setDesignerAiOpen(true);
                setDesignerOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-[#D2E3FC] bg-[#E8F0FE] px-5 py-2 text-sm font-semibold text-[#1967D2] hover:bg-[#D2E3FC] transition"
            >
              <Sparkles className="h-4 w-4" /> Design with AI
            </button>
            <button
              onClick={() => {
                setEditingTemplate(null);
                setDesignerAiOpen(false);
                setDesignerOpen(true);
              }}
              className="gemini-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold text-white shadow-xs transition"
            >
              <Upload className="h-4 w-4" /> Upload Template
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((tpl) => {
            const thumb = tpl.renderImageUrl || tpl.fileUrl;
            return (
              <div
                key={tpl.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-[#E1E5EA] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.03)]"
              >
                <div className="aspect-[1.414/1] bg-[#F0F4F9] overflow-hidden border-b border-[#E1E5EA]">
                  <img src={thumb} alt={tpl.name} className="h-full w-full object-contain" />
                </div>

                <div className="flex flex-1 flex-col justify-between p-4 gap-3">
                  <div>
                    <h3 className="font-semibold text-[#1F1F1F]">{tpl.name}</h3>
                    <p className="text-xs text-[#5F6368] mt-0.5">
                      {tpl.fields.length} fields · {tpl.certificateCount || 0} issued
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 border-t border-[#F1F3F4] pt-3">
                    <Link
                      to={`/admin/issue?templateId=${tpl.id}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-3 py-1.5 text-xs font-medium text-[#1967D2] hover:bg-[#D2E3FC] transition"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" /> Issue
                    </Link>
                    <button
                      onClick={() => {
                        setEditingTemplate(tpl);
                        setDesignerAiOpen(false);
                        setDesignerOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DADCE0] px-3 py-1.5 text-xs font-medium text-[#3C4043] hover:bg-[#F1F3F4] transition"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      onClick={() => handleDownloadTemplate(tpl)}
                      className="rounded-lg p-1.5 text-[#1A73E8] hover:bg-[#E8F0FE]"
                      title="Download Template"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(tpl)}
                      className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {designerOpen && (
        <TemplateDesignerModal
          existingTemplate={editingTemplate}
          customFonts={customFonts}
          initialAiOpen={designerAiOpen}
          onFontUploaded={(font) => setCustomFonts((prev) => [font, ...prev])}
          onClose={() => setDesignerOpen(false)}
          onSaved={() => {
            setDesignerOpen(false);
            loadData();
          }}
        />
      )}

      {canvasStudioOpen && (
        <CanvasTemplateStudio
          customFonts={customFonts}
          onClose={() => setCanvasStudioOpen(false)}
          onSaved={() => {
            setCanvasStudioOpen(false);
            loadData();
          }}
        />
      )}
    </div>
  );
};
