import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { AuthStatus } from './types';
import { api } from './lib/api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VerifyPage } from './pages/VerifyPage';
import { AdminAuthGate } from './pages/admin/AdminAuthGate';
import { AdminLayout } from './pages/admin/AdminLayout';
import { TemplatesPage } from './pages/admin/TemplatesPage';
import { IssuePage } from './pages/admin/IssuePage';
import { RegistryPage } from './pages/admin/RegistryPage';
import { SecurityPage } from './pages/admin/SecurityPage';

const AdminGuard: React.FC = () => {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);

  const checkAuth = () => {
    api.auth
      .status()
      .then(setAuthStatus)
      .catch(() => setAuthStatus({ needsSetup: false, authenticated: false, user: null }));
  };

  useEffect(() => {
    checkAuth();
  }, []);

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  if (!authStatus.authenticated || !authStatus.user) {
    return <AdminAuthGate status={authStatus} onAuthenticated={checkAuth} />;
  }

  return <AdminLayout username={authStatus.user.username} onLogout={checkAuth} />;
};

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<VerifyPage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/verify/:certId" element={<VerifyPage />} />

          <Route path="/admin" element={<AdminGuard />}>
            <Route index element={<TemplatesPage />} />
            <Route path="templates" element={<Navigate to="/admin" replace />} />
            <Route path="issue" element={<IssuePage />} />
            <Route path="certificates" element={<RegistryPage />} />
            <Route path="registry" element={<Navigate to="/admin/certificates" replace />} />
            <Route path="settings" element={<SecurityPage />} />
            <Route path="security" element={<Navigate to="/admin/settings" replace />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
