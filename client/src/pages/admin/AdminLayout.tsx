import React from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Award,
  ExternalLink,
  FilePlus2,
  Layers,
  LogOut,
  ScrollText,
  Settings,
} from 'lucide-react';
import { api } from '../../lib/api';

interface AdminLayoutProps {
  username: string;
  onLogout: () => void;
}

const navItems = [
  { to: '/admin', end: true, label: 'Templates', icon: Layers },
  { to: '/admin/issue', label: 'Issue', icon: FilePlus2 },
  { to: '/admin/certificates', label: 'Certificates', icon: ScrollText },
];

export const AdminLayout: React.FC<AdminLayoutProps> = ({ username, onLogout }) => {
  const handleSignOut = async () => {
    await api.auth.logout();
    onLogout();
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-6">
            <Link to="/admin" className="flex items-center gap-2 font-bold text-slate-900">
              <span className="rounded-lg bg-indigo-600 p-1.5 text-white">
                <Award className="h-4 w-4" />
              </span>
              <span className="hidden sm:inline">CertVerify</span>
            </Link>

            <nav className="flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Verify Page <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </Link>

            <NavLink
              to="/admin/settings"
              className={({ isActive }) =>
                `rounded-lg p-2 transition ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                }`
              }
              title={`Settings (${username})`}
            >
              <Settings className="h-4 w-4" />
            </NavLink>

            <button
              onClick={handleSignOut}
              className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 transition"
              title="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 p-5 sm:p-6">
        <Outlet />
      </main>
    </div>
  );
};
