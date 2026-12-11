import React, { useEffect, useState } from 'react';
import { Edit3, FilePlus2, Layers, Plus, Trash2, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { CustomFont, Template } from '../../types';
import { api } from '../../lib/api';
import { TemplateDesignerModal } from '../../components/TemplateDesignerModal';

export const TemplatesPage: React.FC = () => {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [loading, setLoading] = useState(true);
  const [designerOpen, setDesignerOpen] = useState(false);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Templates</h1>
          <p className="text-sm text-slate-500">
            Upload any certificate image or PDF and place your fields on it.
          </p>
        </div>

        <button
          onClick={() => {
            setEditingTemplate(null);
            setDesignerOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          New Template
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Loading...</div>
      ) : templates.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-12 text-center">
          <Layers className="mx-auto mb-3 h-8 w-8 text-indigo-600" />
          <h2 className="text-base font-semibold text-slate-900">No templates yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
            Upload any PNG, JPG, SVG, or PDF template to get started.
          </p>
          <button
            onClick={() => {
              setEditingTemplate(null);
              setDesignerOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Upload className="h-4 w-4" /> Upload Template
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((tpl) => {
            const thumb = tpl.renderImageUrl || tpl.fileUrl;
            return (
              <div
                key={tpl.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
              >
                <div className="aspect-[1.414/1] bg-slate-100 overflow-hidden border-b border-slate-200">
                  <img src={thumb} alt={tpl.name} className="h-full w-full object-contain" />
                </div>

                <div className="flex flex-1 flex-col justify-between p-4 gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">{tpl.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {tpl.fields.length} fields · {tpl.certificateCount || 0} issued
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 border-t border-slate-100 pt-3">
                    <Link
                      to={`/admin/issue?templateId=${tpl.id}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" /> Issue
                    </Link>
                    <button
                      onClick={() => {
                        setEditingTemplate(tpl);
                        setDesignerOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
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
          onFontUploaded={(font) => setCustomFonts((prev) => [font, ...prev])}
          onClose={() => setDesignerOpen(false)}
          onSaved={() => {
            setDesignerOpen(false);
            loadData();
          }}
        />
      )}
    </div>
  );
};
