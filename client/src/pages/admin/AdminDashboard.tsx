import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  FilePlus2,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { AdminStats } from '../../types';
import { api } from '../../lib/api';

export const AdminDashboard: React.FC = () => {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.certificates
      .stats()
      .then(setStats)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading dashboard...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Issuer Overview</h1>
          <p className="text-sm text-slate-500">
            Upload any certificate template, map dynamic fields, and issue Ed25519 + registry verified credentials.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/admin/templates"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" />
            Manage Templates
          </Link>
          <Link
            to="/admin/issue"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <FilePlus2 className="h-4 w-4" />
            Issue Certificates
          </Link>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Templates</span>
            <Layers className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{stats?.templatesCount ?? 0}</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Active Certificates</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{stats?.activeCerts ?? 0}</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Revoked</span>
            <ShieldAlert className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{stats?.revokedCerts ?? 0}</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Public Verifications</span>
            <ShieldCheck className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{stats?.verifications ?? 0}</div>
        </div>
      </div>

      {/* Getting Started when empty */}
      {stats && stats.templatesCount === 0 && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6">
          <h2 className="text-base font-semibold text-indigo-950">No templates uploaded yet</h2>
          <p className="mt-1 text-sm text-indigo-900/80">
            This studio works with any random template you provide (PNG, JPG, WebP, SVG, or PDF). Upload your first template and drag fields onto it to start issuing verifiable certificates.
          </p>
          <Link
            to="/admin/templates"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Upload className="h-4 w-4" /> Upload First Template
          </Link>
        </div>
      )}

      {/* Recent Certificates */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Recently Issued Certificates</h2>
          <Link to="/admin/registry" className="text-xs font-medium text-indigo-600 hover:underline">
            View Full Registry
          </Link>
        </div>
        {!stats?.recentCerts?.length ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No certificates issued yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Certificate ID</th>
                  <th className="px-5 py-3">Recipient</th>
                  <th className="px-5 py-3">Template</th>
                  <th className="px-5 py-3">Issue Date</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {stats.recentCerts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">{c.id}</td>
                    <td className="px-5 py-3 font-medium text-slate-900">{c.recipientName}</td>
                    <td className="px-5 py-3 text-slate-600">{c.templateName || c.templateId}</td>
                    <td className="px-5 py-3 text-slate-600">{c.issueDate}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          c.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {c.status === 'active' ? 'Active' : 'Revoked'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
