export type FieldType =
  | 'recipient_name'
  | 'certificate_id'
  | 'issue_date'
  | 'qr_code'
  | 'signature'
  | 'custom'
  | 'static_text'
  | 'line'
  | 'icon'
  | 'image';

export interface TemplateField {
  id: string;
  type: FieldType;
  key: string;
  label: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  fontFamily: 'sans' | 'serif' | 'mono';
  customFontId?: string;
  fontSizeRatio: number; // fraction of template width
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  color: string;
  maskColor?: string;
  align: 'left' | 'center' | 'right';
  uppercase?: boolean;
  dateFormat?: 'MMMM D, YYYY' | 'MMM D, YYYY' | 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  staticText?: string;
  qrBackground?: 'white' | 'transparent';
  signatureImageUrl?: string;
  iconName?: string;
  strokeWidth?: number;
}

export interface Template {
  id: string;
  name: string;
  description: string;
  fileName: string;
  mimeType: string;
  fileUrl: string;
  renderImageUrl: string | null;
  width: number;
  height: number;
  fields: TemplateField[];
  certificateCount?: number;
  sharedBy?: string;
  isShared?: boolean;
  shareToken?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomFont {
  id: string;
  name: string;
  fileName: string;
  url: string;
  createdAt: string;
}

export interface Certificate {
  id: string;
  templateId: string;
  templateName?: string;
  recipientName: string;
  issuerName: string;
  issueDate: string;
  fields: Record<string, string>;
  token: string;
  signature: string;
  kid: string;
  status: 'active' | 'revoked';
  revokedAt?: string | null;
  revocationReason?: string | null;
  createdAt: string;
  verificationUrl?: string;
}

export interface SigningKeyInfo {
  kid: string;
  algorithm: string;
  publicKeyPem: string;
  publicKeyJwk: Record<string, unknown>;
  fingerprint: string;
  isActive: boolean;
  createdAt: string;
}

export interface VerificationResult {
  overallStatus: 'verified' | 'revoked' | 'signature_only' | 'tampered' | 'not_found';
  signatureValid: boolean;
  registryStatus: 'active' | 'revoked' | 'not_found' | 'tampered';
  cryptographicProof: {
    algorithm: string;
    kid: string | null;
    fingerprint: string | null;
    error: string | null;
  };
  certificate: {
    id: string;
    templateId: string;
    templateName: string;
    recipientName: string;
    issuerName: string;
    issueDate: string;
    fields: Record<string, string>;
    status: string;
    revokedAt?: string | null;
    revocationReason?: string | null;
    createdAt?: string;
    kid?: string;
  } | null;
  canDownloadPdf: boolean;
}

export interface ExternalVerificationResult {
  mode: 'external';
  status: 'issuer_confirmed' | 'reachable' | 'manual_check' | 'not_found';
  issuerDomain: string;
  verificationUrl: string;
  httpStatus: number | null;
  title: string;
  description: string;
  matchedIds: string[];
  hasPdfSignature: boolean;
  summary: string;
}

export interface AuthUser {
  id: number;
  username: string;
  email?: string | null;
  role?: 'owner' | 'admin';
}

export interface AuthStatus {
  needsSetup: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  emailConfigured?: boolean;
}

export interface AdminAccount {
  id: number;
  username: string;
  email: string | null;
  role: 'owner' | 'admin';
  status: 'active' | 'pending_approval' | 'rejected';
  emailVerified: boolean;
  createdAt: string;
}

export interface LoginLogEntry {
  id: number;
  adminId: number | null;
  identifier: string;
  username: string | null;
  email: string | null;
  success: boolean;
  reason: string;
  ipAddress: string;
  createdAt: string;
}

export interface LoginLogsResponse {
  totalSuccessful: number;
  totalFailed: number;
  uniqueUsers: number;
  perUserCounts: Array<{
    username: string;
    email: string | null;
    loginCount: number;
    lastLoginAt: string;
  }>;
  recentLogs: LoginLogEntry[];
}

export interface AdminStats {
  templatesCount: number;
  totalCerts: number;
  activeCerts: number;
  revokedCerts: number;
  verifications: number;
  recentCerts: Certificate[];
}

export interface VerificationLog {
  id: number;
  certificate_id: string | null;
  method: string;
  signature_valid: number;
  registry_status: string;
  checked_at: string;
}
