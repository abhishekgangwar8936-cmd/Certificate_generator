import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  FilePlus2,
  Layers,
  LayoutTemplate,
  Plus,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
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
  const [shareModalTpl, setShareModalTpl] = useState<Template | null>(null);
  const [adminList, setAdminList] = useState<Array<{ id: number; username: string; role: string }>>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [selectedAdminIds, setSelectedAdminIds] = useState<number[]>([]);
  const [adminSearch, setAdminSearch] = useState('');
  const [sharingDirect, setSharingDirect] = useState(false);
  const [shareSuccessMsg, setShareSuccessMsg] = useState<string | null>(null);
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

  const handleOpenShare = async (tpl: Template) => {
    setError(null);
    setShareSuccessMsg(null);
    setSelectedAdminIds([]);
    setAdminSearch('');
    setShareModalTpl(tpl);
    setLoadingAdmins(true);
    try {
      const admins = await api.templates.listAdmins();
      setAdminList(admins);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admins');
    } finally {
      setLoadingAdmins(false);
    }
  };

  const toggleAdminTarget = (id: number) => {
    setSelectedAdminIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleDirectShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareModalTpl || selectedAdminIds.length === 0) return;
    setSharingDirect(true);
    setError(null);
    try {
      const res = await api.templates.shareDirect(shareModalTpl.id, selectedAdminIds);
      setShareSuccessMsg(
        `Template sent directly to ${res.recipients.join(', ')}!`
      );
      setSelectedAdminIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to share template');
    } finally {
      setSharingDirect(false);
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
                      {tpl.sharedBy && (
                        <span className="shrink-0 rounded-full bg-[#E8F0FE] px-2 py-0.5 text-[10px] font-semibold text-[#1967D2]">
                          From @{tpl.sharedBy}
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

      {/* Direct Share Template Modal */}
      {shareModalTpl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleDirectShareSubmit}
            className="w-full max-w-md rounded-3xl border border-[#E1E5EA] bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F0FE] text-[#1A73E8]">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Share Template</h3>
                  <p className="text-xs text-slate-500">
                    Send &ldquo;{shareModalTpl.name}&rdquo; directly to another Certify admin&apos;s dashboard.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareModalTpl(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {shareSuccessMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                {shareSuccessMsg}
              </div>
            )}

            {loadingAdmins ? (
              <div className="py-6 text-center text-xs text-slate-500">Loading Certify admins...</div>
            ) : adminList.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                No other active Certify admins found yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={adminSearch}
                    onChange={(e) => setAdminSearch(e.target.value)}
                    placeholder="Search admin username..."
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-[#1A73E8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const visibleIds = adminList
                        .filter((a) =>
                          a.username.toLowerCase().includes(adminSearch.trim().toLowerCase())
                        )
                        .map((a) => a.id);
                      const allSelected = visibleIds.every((id) => selectedAdminIds.includes(id));
                      setSelectedAdminIds(allSelected ? [] : visibleIds);
                    }}
                    className="rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Select All
                  </button>
                </div>

                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 rounded-2xl border border-slate-200">
                  {adminList
                    .filter((a) =>
                      a.username.toLowerCase().includes(adminSearch.trim().toLowerCase())
                    )
                    .map((admin) => {
                      const checked = selectedAdminIds.includes(admin.id);
                      return (
                        <label
                          key={admin.id}
                          className="flex cursor-pointer items-center justify-between px-3.5 py-2.5 hover:bg-[#F8FAFD]"
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAdminTarget(admin.id)}
                              className="h-4 w-4 rounded border-slate-300 accent-[#1A73E8]"
                            />
                            <span className="text-xs font-medium text-slate-800">
                              {admin.username}
                            </span>
                          </div>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-600">
                            {admin.role}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShareModalTpl(null)}
                className="rounded-full border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={sharingDirect || selectedAdminIds.length === 0}
                className="gemini-btn inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {sharingDirect
                  ? 'Sending...'
                  : `Send Template${selectedAdminIds.length > 0 ? ` (${selectedAdminIds.length})` : ''}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
