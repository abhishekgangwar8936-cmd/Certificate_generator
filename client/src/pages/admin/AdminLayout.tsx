import React from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  ExternalLink,
  FilePlus2,
  Layers,
  LogOut,
  ScrollText,
  Settings,
} from 'lucide-react';
import { api } from '../../lib/api';
import { CertifyLogo } from '../../components/CertifyLogo';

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
    <div className="min-h-screen bg-[#F8FAFD] flex flex-col">
      <header className="border-b border-[#E1E5EA] bg-white/95 backdrop-blur-md sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-6">
            <Link to="/admin" className="flex items-center">
              <CertifyLogo />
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
                      `inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                        isActive
                          ? 'bg-[#E8F0FE] text-[#1967D2]'
                          : 'text-[#5F6368] hover:bg-[#F1F3F4] hover:text-[#1F1F1F]'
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
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[#DADCE0] bg-white px-3.5 py-1.5 text-xs font-medium text-[#3C4043] hover:bg-[#F1F3F4] transition"
            >
              Verify Page <ExternalLink className="h-3.5 w-3.5 text-[#5F6368]" />
            </Link>

            <NavLink
              to="/admin/settings"
              className={({ isActive }) =>
                `rounded-full p-2 transition ${
                  isActive
                    ? 'bg-[#E8F0FE] text-[#1967D2]'
                    : 'text-[#5F6368] hover:bg-[#F1F3F4] hover:text-[#1F1F1F]'
                }`
              }
              title={`Settings (${username})`}
            >
              <Settings className="h-4 w-4" />
            </NavLink>

            <button
              onClick={handleSignOut}
              className="rounded-full p-2 text-[#5F6368] hover:bg-[#FCE8E6] hover:text-[#C5221F] transition"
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
