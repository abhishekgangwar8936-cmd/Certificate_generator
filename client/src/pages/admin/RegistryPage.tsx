import React, { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Certificate, CustomFont, Template } from '../../types';
import { api } from '../../lib/api';
import { downloadCertificateAsPng } from '../../lib/templateAsset';
import { CertificatePreview } from '../../components/CertificatePreview';

export const RegistryPage: React.FC = () => {
  const [certs, setCerts] = useState<Certificate[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');
  const [templateFilter, setTemplateFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [previewCert, setPreviewCert] = useState<Certificate | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadCerts = async () => {
    setLoading(true);
    try {
      const data = await api.certificates.list({
        q: query,
        status: statusFilter,
        templateId: templateFilter,
      });
      setCerts(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.all([api.templates.list(), api.templates.listFonts()])
      .then(([tpls, fonts]) => {
        setTemplates(tpls);
        setCustomFonts(fonts);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadCerts, 180);
    return () => clearTimeout(timer);
  }, [query, statusFilter, templateFilter]);

  const handleRevoke = async (cert: Certificate) => {
    const reason = window.prompt(
      `Enter revocation reason for ${cert.recipientName} (${cert.id}):`,
      'Revoked by administrator'
    );
    if (reason === null) return;
    const updated = await api.certificates.revoke(cert.id, reason);
    setCerts((prev) => prev.map((c) => (c.id === cert.id ? { ...c, ...updated } : c)));
  };

  const handleReinstate = async (cert: Certificate) => {
    const updated = await api.certificates.reinstate(cert.id);
    setCerts((prev) => prev.map((c) => (c.id === cert.id ? { ...c, ...updated } : c)));
  };

  const handleDelete = async (cert: Certificate) => {
    if (
      !window.confirm(
        `Permanently delete certificate ${cert.id} for "${cert.recipientName}"? This cannot be undone and its verification link will stop working.`
      )
    ) {
      return;
    }
    await api.certificates.delete(cert.id);
    setCerts((prev) => prev.filter((c) => c.id !== cert.id));
    if (previewCert?.id === cert.id) setPreviewCert(null);
  };

  const copyLink = async (cert: Certificate) => {
    const url = cert.verificationUrl || `${window.location.origin}/verify?token=${encodeURIComponent(cert.token)}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(cert.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const getTemplateForCert = (cert: Certificate) =>
    templates.find((t) => t.id === cert.templateId) || null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Issued Certificates</h1>
        <p className="text-sm text-slate-500">
          Search, download, share, or revoke issued certificates.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by ID, recipient, or field value..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'revoked')}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active Only</option>
          <option value="revoked">Revoked Only</option>
        </select>

        <select
          value={templateFilter}
          onChange={(e) => setTemplateFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="all">All Templates</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading registry...</div>
        ) : certs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No matching certificates found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Certificate ID</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Template</th>
                  <th className="px-4 py-3">Issue Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {certs.map((cert) => {
                  const tpl = getTemplateForCert(cert);
                  return (
                    <tr key={cert.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                        {cert.id}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{cert.recipientName}</div>
                        {cert.issuerName && (
                          <div className="text-xs text-slate-500">By {cert.issuerName}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {cert.templateName || cert.templateId}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{cert.issueDate}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            cert.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {cert.status === 'active' ? 'Active' : 'Revoked'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setPreviewCert(cert)}
                            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Preview Certificate"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <a
                            href={`/api/certificates/${cert.id}/pdf`}
                            className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50"
                            title="Download PDF"
                          >
                            <FileText className="h-4 w-4" />
                          </a>
                          {tpl && (
                            <button
                              onClick={() => downloadCertificateAsPng(tpl, cert, customFonts)}
                              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                              title="Download PNG"
                            >
                              <ImageIcon className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            onClick={() => copyLink(cert)}
                            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Copy Verification Link"
                          >
                            {copiedId === cert.id ? (
                              <Check className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                          {cert.verificationUrl && (
                            <a
                              href={cert.verificationUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                              title="Open Verifier"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          )}
                          {cert.status === 'active' ? (
                            <button
                              onClick={() => handleRevoke(cert)}
                              className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50"
                              title="Revoke Certificate"
                            >
                              <Ban className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              onClick={() => handleReinstate(cert)}
                              className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                              title="Reinstate Certificate"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleDelete(cert)}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                            title="Delete Certificate"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewCert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {previewCert.recipientName} — <span className="font-mono">{previewCert.id}</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Signed by key <span className="font-mono">{previewCert.kid}</span>
                </p>
              </div>
              <button
                onClick={() => setPreviewCert(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 bg-slate-50 max-h-[80vh] overflow-y-auto space-y-4">
              {(() => {
                const tpl = getTemplateForCert(previewCert);
                if (!tpl) {
                  return <div className="text-sm text-slate-500">Template preview unavailable.</div>;
                }
                return (
                  <CertificatePreview
                    template={tpl}
                    customFonts={customFonts}
                    verificationUrl={
                      previewCert.verificationUrl ||
                      `${window.location.origin}/verify?token=${encodeURIComponent(previewCert.token)}`
                    }
                    values={{
                      certificateId: previewCert.id,
                      recipientName: previewCert.recipientName,
                      issueDate: previewCert.issueDate,
                      fields: previewCert.fields,
                    }}
                  />
                );
              })()}

              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs font-semibold text-slate-600 mb-1">
                  Compact Ed25519 Signed Token
                </div>
                <div className="break-all font-mono text-[11px] text-slate-500 bg-slate-50 p-2 rounded">
                  {previewCert.token}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
