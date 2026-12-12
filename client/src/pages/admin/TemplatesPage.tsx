import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  Layers,
  LayoutTemplate,
  Link2,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import type { CustomFont, Template } from '../../types';
import { api } from '../../lib/api';
import { TemplateDesignerModal } from '../../components/TemplateDesignerModal';
import { CanvasTemplateStudio } from '../../components/CanvasTemplateStudio';

export const TemplatesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [loading, setLoading] = useState(true);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [designerAiOpen, setDesignerAiOpen] = useState(false);
  const [canvasStudioOpen, setCanvasStudioOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [shareModalTpl, setShareModalTpl] = useState<Template | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [sharedPreview, setSharedPreview] = useState<(Template & { sharedBy: string }) | null>(null);
  const [importing, setImporting] = useState(false);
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

  const extractShareToken = (raw: string) => {
    const trimmed = raw.trim();
    const m = trimmed.match(/[?&]import=([^&#]+)/);
    if (m) return decodeURIComponent(m[1]);
    return trimmed;
  };

  useEffect(() => {
    const token = searchParams.get('import');
    if (token) {
      setImportInput(token);
      setImportModalOpen(true);
      api.templates
        .getShared(token)
        .then(setSharedPreview)
        .catch((err) => setError(err instanceof Error ? err.message : 'Invalid share link'));
    }
  }, [searchParams]);

  const handleOpenShare = async (tpl: Template) => {
    setError(null);
    setCopiedShare(false);
    try {
      if (tpl.isShared && tpl.shareToken) {
        setShareModalTpl(tpl);
        return;
      }
      const res = await api.templates.share(tpl.id);
      const updated = { ...tpl, isShared: res.isShared, shareToken: res.shareToken };
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? updated : t)));
      setShareModalTpl(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create share link');
    }
  };

  const handleStopSharing = async (tpl: Template) => {
    try {
      await api.templates.unshare(tpl.id);
      setTemplates((prev) =>
        prev.map((t) => (t.id === tpl.id ? { ...t, isShared: false, shareToken: null } : t))
      );
      setShareModalTpl(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop sharing');
    }
  };

  const handleLookupShared = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const token = extractShareToken(importInput);
    if (!token) return;
    setError(null);
    try {
      const data = await api.templates.getShared(token);
      setSharedPreview(data);
    } catch (err) {
      setSharedPreview(null);
      setError(err instanceof Error ? err.message : 'Shared template not found');
    }
  };

  const handleImportShared = async () => {
    const token = sharedPreview?.shareToken || extractShareToken(importInput);
    if (!token) return;
    setImporting(true);
    setError(null);
    try {
      const imported = await api.templates.importShared(token);
      setTemplates((prev) => [imported, ...prev]);
      setImportModalOpen(false);
      setSharedPreview(null);
      setImportInput('');
      if (searchParams.has('import')) {
        searchParams.delete('import');
        setSearchParams(searchParams, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import template');
    } finally {
      setImporting(false);
    }
  };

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
            onClick={() => {
              setSharedPreview(null);
              setImportInput('');
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-full border border-[#DADCE0] bg-white px-4 py-2 text-sm font-semibold text-[#3C4043] hover:bg-[#F1F3F4] transition"
          >
            <Link2 className="h-4 w-4 text-[#1A73E8]" />
            Import Shared
          </button>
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
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-[#1F1F1F] truncate">{tpl.name}</h3>
                      {tpl.isShared && (
                        <span className="shrink-0 rounded-full bg-[#E8F0FE] px-2 py-0.5 text-[10px] font-semibold text-[#1967D2]">
                          Shared
                        </span>
                      )}
                    </div>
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
                      onClick={() => handleOpenShare(tpl)}
                      className="rounded-lg p-1.5 text-[#1A73E8] hover:bg-[#E8F0FE]"
                      title="Share Template"
                    >
                      <Share2 className="h-4 w-4" />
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

      {/* Share Template Modal */}
      {shareModalTpl && shareModalTpl.shareToken && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-[#E1E5EA] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Share Template</h3>
                <p className="text-xs text-slate-500">
                  Any Certify admin with this link can import a copy of &ldquo;{shareModalTpl.name}&rdquo; into their account.
                </p>
              </div>
              <button
                onClick={() => setShareModalTpl(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={`${window.location.origin}/admin/templates?import=${shareModalTpl.shareToken}`}
                className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
              />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(
                    `${window.location.origin}/admin/templates?import=${shareModalTpl.shareToken}`
                  );
                  setCopiedShare(true);
                  setTimeout(() => setCopiedShare(false), 1800);
                }}
                className="gemini-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white"
              >
                {copiedShare ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedShare ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleStopSharing(shareModalTpl)}
                className="text-xs font-medium text-red-600 hover:underline"
              >
                Stop Sharing (Disable Link)
              </button>
              <button
                type="button"
                onClick={() => setShareModalTpl(null)}
                className="rounded-full border border-slate-200 px-4 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Shared Template Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-[#E1E5EA] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Import Shared Template</h3>
                <p className="text-xs text-slate-500">
                  Paste a template share link or code from another Certify admin.
                </p>
              </div>
              <button
                onClick={() => {
                  setImportModalOpen(false);
                  if (searchParams.has('import')) {
                    searchParams.delete('import');
                    setSearchParams(searchParams, { replace: true });
                  }
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleLookupShared} className="flex gap-2">
              <input
                type="text"
                value={importInput}
                onChange={(e) => setImportInput(e.target.value)}
                placeholder="Paste share link or code..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                required
              />
              <button
                type="submit"
                className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Preview
              </button>
            </form>

            {sharedPreview && (
              <div className="rounded-2xl border border-[#E1E5EA] bg-[#F8FAFD] p-4 space-y-3">
                <div className="aspect-[1.414/1] overflow-hidden rounded-xl border border-[#E1E5EA] bg-white">
                  <img
                    src={sharedPreview.renderImageUrl || sharedPreview.fileUrl}
                    alt={sharedPreview.name}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-900">{sharedPreview.name}</div>
                  <div className="text-xs text-slate-500">
                    Shared by {sharedPreview.sharedBy} · {sharedPreview.fields.length} fields
                  </div>
                </div>
                <button
                  type="button"
                  disabled={importing}
                  onClick={handleImportShared}
                  className="gemini-btn w-full rounded-full py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {importing ? 'Importing...' : 'Add to My Templates'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
