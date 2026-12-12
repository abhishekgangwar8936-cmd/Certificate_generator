import type {
  AdminAccount,
  AdminStats,
  AuthStatus,
  AuthUser,
  Certificate,
  CustomFont,
  ExternalVerificationResult,
  LoginLogsResponse,
  SigningKeyInfo,
  Template,
  VerificationLog,
  VerificationResult,
} from '../types';

async function request<T>(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 30_000, ...fetchOpts } = options;
  const isFormData = fetchOpts.body instanceof FormData;
  const headers: Record<string, string> = isFormData
    ? {}
    : { 'Content-Type': 'application/json' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'include',
      ...fetchOpts,
      signal: controller.signal,
      headers: {
        ...headers,
        ...(fetchOpts.headers as Record<string, string> | undefined),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.');
    }
    throw new Error('Network error: unable to reach server.');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore non-json
    }
    throw new Error(msg);
  }

  return res.json() as Promise<T>;
}

export const api = {
  auth: {
    status: () => request<AuthStatus>('/api/auth/status'),
    setup: (username: string, password: string, email?: string) =>
      request<{ authenticated: boolean; user: AuthUser }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ username, password, email }),
      }),
    login: (identifier: string, password: string, turnstileToken?: string) =>
      request<{ authenticated: boolean; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        headers: turnstileToken ? { 'X-Turnstile-Token': turnstileToken } : undefined,
        body: JSON.stringify({ identifier, password }),
      }),
    registerRequest: (email: string, username: string, password: string, turnstileToken?: string) =>
      request<{ ok: boolean; email: string; message: string }>('/api/auth/register-request', {
        method: 'POST',
        headers: turnstileToken ? { 'X-Turnstile-Token': turnstileToken } : undefined,
        body: JSON.stringify({ email, username, password }),
      }),
    verifyEmail: (payload: { email?: string; otp?: string; token?: string }) =>
      request<{ ok: boolean; email: string; username: string; status: string; message: string }>(
        '/api/auth/verify-email',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    listAccounts: () => request<AdminAccount[]>('/api/auth/accounts'),
    loginLogs: () => request<LoginLogsResponse>('/api/auth/login-logs'),
    approveAccount: (id: number) =>
      request<{ ok: boolean }>(`/api/auth/accounts/${id}/approve`, { method: 'POST' }),
    rejectAccount: (id: number) =>
      request<{ ok: boolean }>(`/api/auth/accounts/${id}/reject`, { method: 'POST' }),
    deleteAccount: (id: number) =>
      request<{ ok: boolean }>(`/api/auth/accounts/${id}`, { method: 'DELETE' }),
    logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: boolean }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
  },

  templates: {
    list: () => request<Template[]>('/api/templates'),
    get: (id: string) => request<Template>(`/api/templates/${id}`),
    create: (formData: FormData) =>
      request<Template>('/api/templates', { method: 'POST', body: formData }),
    update: (id: string, formDataOrJson: FormData | Record<string, unknown>) =>
      request<Template>(`/api/templates/${id}`, {
        method: 'PUT',
        body: formDataOrJson instanceof FormData ? formDataOrJson : JSON.stringify(formDataOrJson),
      }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/templates/${id}`, { method: 'DELETE' }),
    listAdmins: () =>
      request<Array<{ id: number; username: string; role: string }>>('/api/templates/admins'),
    shareDirect: (id: string, targetAdminIds: number[]) =>
      request<{ ok: boolean; count: number; recipients: string[] }>(
        `/api/templates/${id}/share-direct`,
        {
          method: 'POST',
          body: JSON.stringify({ targetAdminIds }),
        }
      ),
    share: (id: string) =>
      request<{ isShared: boolean; shareToken: string }>(`/api/templates/${id}/share`, {
        method: 'POST',
      }),
    unshare: (id: string) =>
      request<{ isShared: boolean; shareToken: null }>(`/api/templates/${id}/share`, {
        method: 'DELETE',
      }),
    getShared: (token: string) =>
      request<Template & { sharedBy: string }>(
        `/api/templates/shared/${encodeURIComponent(token)}`
      ),
    importShared: (token: string) =>
      request<Template>(`/api/templates/shared/${encodeURIComponent(token)}/import`, {
        method: 'POST',
      }),
    aiGenerate: (payload: { prompt: string; orientation?: 'landscape' | 'portrait' }) =>
      request<{
        provider: string;
        name: string;
        width: number;
        height: number;
        svg: string;
        fields: import('../types').TemplateField[];
      }>('/api/templates/ai-generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    listFonts: () => request<CustomFont[]>('/api/templates/fonts'),
    uploadFont: (formData: FormData) =>
      request<CustomFont>('/api/templates/fonts', { method: 'POST', body: formData }),
    uploadAsset: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return request<{ url: string; fileName: string }>('/api/templates/assets', {
        method: 'POST',
        body: fd,
      });
    },
  },

  certificates: {
    stats: () => request<AdminStats>('/api/certificates/stats'),
    logs: () => request<VerificationLog[]>('/api/certificates/logs'),
    keys: () => request<SigningKeyInfo[]>('/api/certificates/keys'),
    rotateKey: () => request<SigningKeyInfo>('/api/certificates/keys/rotate', { method: 'POST' }),
    getPublicUrlSettings: () =>
      request<{ configuredUrl: string; effectiveUrl: string; detectedLanIp: string | null }>(
        '/api/certificates/settings/public-url'
      ),
    setPublicUrlSettings: (url: string) =>
      request<{ configuredUrl: string; effectiveUrl: string; detectedLanIp: string | null }>(
        '/api/certificates/settings/public-url',
        { method: 'PUT', body: JSON.stringify({ url }) }
      ),
    list: (params: { q?: string; status?: string; templateId?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.q) qs.set('q', params.q);
      if (params.status) qs.set('status', params.status);
      if (params.templateId) qs.set('templateId', params.templateId);
      return request<Certificate[]>(`/api/certificates?${qs.toString()}`);
    },
    issue: (
      payload: {
        templateId: string;
        recipientName: string;
        issuerName: string;
        issueDate: string;
        fields: Record<string, string>;
        publicBaseUrl?: string;
        certificateId?: string;
      },
      idempotencyKey?: string
    ) =>
      request<Certificate>('/api/certificates/issue', {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      }),
    parseCsv: (fileOrText: File | string) => {
      if (typeof fileOrText === 'string') {
        return request<{ headers: string[]; rows: Record<string, string>[] }>(
          '/api/certificates/parse-csv',
          { method: 'POST', body: JSON.stringify({ csvText: fileOrText }) }
        );
      }
      const fd = new FormData();
      fd.append('file', fileOrText);
      return request<{ headers: string[]; rows: Record<string, string>[] }>(
        '/api/certificates/parse-csv',
        { method: 'POST', body: fd }
      );
    },
    bulkIssue: (
      payload: {
        templateId: string;
        items: Array<{
          recipientName: string;
          issuerName?: string;
          issueDate?: string;
          certificateId?: string;
          fields: Record<string, string>;
        }>;
        defaultIssueDate?: string;
        defaultIssuerName?: string;
      },
      idempotencyKey?: string
    ) =>
      request<{ count: number; certificates: Certificate[] }>('/api/certificates/bulk', {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      }),
    downloadBulkZip: async (certificateIds: string[], fileName?: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90_000);
      let res: Response;
      try {
        res = await fetch('/api/certificates/bulk-zip', {
          method: 'POST',
          credentials: 'include',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ certificateIds }),
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new Error('ZIP export timed out. Try exporting fewer certificates at once.');
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error('Failed to generate ZIP bundle');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || `certificates-bundle-${Date.now()}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    },
    revoke: (id: string, reason: string) =>
      request<Certificate>(`/api/certificates/${id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    reinstate: (id: string) =>
      request<Certificate>(`/api/certificates/${id}/reinstate`, { method: 'POST' }),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/certificates/${id}`, { method: 'DELETE' }),
  },

  public: {
    securityConfig: () => request<{ turnstileSiteKey: string | null }>('/api/public/security-config'),
    verify: (params: { id?: string; token?: string; method?: string; turnstileToken?: string }) => {
      const qs = new URLSearchParams();
      if (params.id) qs.set('id', params.id);
      if (params.token) qs.set('token', params.token);
      if (params.method) qs.set('method', params.method);
      return request<VerificationResult>(`/api/public/verify?${qs.toString()}`, {
        headers: params.turnstileToken ? { 'X-Turnstile-Token': params.turnstileToken } : undefined,
      });
    },
    verifyExternal: (
      payload: { url: string; extractedText?: string; hasPdfSignature?: boolean },
      turnstileToken?: string
    ) =>
      request<ExternalVerificationResult>('/api/public/verify-external', {
        method: 'POST',
        headers: turnstileToken ? { 'X-Turnstile-Token': turnstileToken } : undefined,
        body: JSON.stringify(payload),
      }),
    keys: () => request<SigningKeyInfo[]>('/api/public/keys'),
  },
};
