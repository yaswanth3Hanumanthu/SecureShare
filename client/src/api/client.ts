export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
const TOKEN_KEY = 'secureshare_jwt';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  defaultSecurityLevel: 1 | 2 | 3 | 4 | 5;
  createdAt: string;
}

export interface DashboardStats {
  totalFiles: number;
  activeShares: number;
  encryptedFiles: number;
  expiringShares: number;
}

export interface FileSummary {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  storageProvider?: 'local' | 's3' | 'gcs';
  encryptionStatus: 'none' | 'aes-256-gcm';
  encryptionMetadata?: {
    algorithm?: string;
    iv?: string;
    authTag?: string;
    keyId?: string;
  };
  integrityHash: string;
  createdAt: string;
  activeSharesCount?: number;
  totalSharesCount?: number;
}

export interface ShareSummary {
  id: string;
  securityLevel: 1 | 2 | 3 | 4 | 5;
  status: 'active' | 'revoked' | 'expired';
  effectiveStatus?: 'active' | 'revoked' | 'expired';
  isLimitReached?: boolean;
  isTimeExpired?: boolean;
  isLocked?: boolean;
  lockedUntil?: string | null;
  hasPassword?: boolean;
  recipientRestrictions?: {
    requireAuth: boolean;
    allowedEmails: string[];
  };
  downloadCount: number;
  maxDownloads?: number;
  expiresAt?: string;
  revokedAt?: string;
  createdAt: string;
  fileId?: {
    id?: string;
    originalFilename?: string;
    fileSize?: number;
    mimeType?: string;
    integrityHash?: string;
  };
}

export interface PublicShareMetadata {
  shareId: string;
  securityLevel: 1 | 2 | 3 | 4 | 5;
  status: 'active' | 'revoked' | 'expired';
  requiresPassword: boolean;
  requiresAuth: boolean;
  isRecipientAuthenticated: boolean;
  isRecipientAuthorized: boolean;
  isLocked: boolean;
  lockedUntil: string | null;
  downloadCount: number;
  maxDownloads: number | null;
  remainingDownloads: number | null;
  expiresAt: string | null;
  createdAt: string;
  file: {
    originalFilename: string;
    mimeType: string;
    fileSize: number;
    encryptionStatus: 'none' | 'aes-256-gcm';
    integrityHash: string | null;
  };
}

export interface CreateSharePayload {
  fileId: string;
  securityLevel: 1 | 2 | 3 | 4 | 5;
  password?: string;
  recipientRestrictions?: {
    requireAuth: boolean;
    allowedEmails: string[];
  };
  expiresAt?: string;
  expiresInMinutes?: number;
  maxDownloads?: number;
  oneTimeDownload?: boolean;
}

export interface AccessLogEntry {
  id: string;
  eventType: string;
  result: 'success' | 'denied';
  reason?: string;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
  fileId?: { id?: string; originalFilename?: string } | string;
  shareId?: { id?: string; securityLevel?: number; status?: string } | string;
  actorUserId?: { name?: string; email?: string } | string;
  timestamp: string;
}

export interface SecurityNotification {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  timestamp: string;
}

export interface FileSecurityDetails {
  file: FileSummary;
  encryptionKey: {
    id: string;
    kmsProvider: string;
    algorithm: string;
    createdAt: string;
  } | null;
  shares: ShareSummary[];
  logs: AccessLogEntry[];
}

export interface IntegrityCheckResult {
  verified: boolean;
  encryptionStatus: 'none' | 'aes-256-gcm';
  gcmAuthenticated: boolean | null;
  sha256Matches: boolean;
  expectedSha256: string;
  computedSha256: string | null;
  durationMs: number;
  error?: string;
}

export interface DashboardOverview {
  stats: DashboardStats;
  recentFiles: FileSummary[];
  recentShares: ShareSummary[];
  recentEvents: AccessLogEntry[];
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const err = payload?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? `Request failed with status ${res.status}`,
    );
  }
  return payload as T;
}

export function uploadFileWithProgress(
  file: File,
  onProgress?: (percent: number) => void,
  options?: { encrypt?: boolean },
): Promise<{ file: FileSummary }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);

    const query = options?.encrypt ? '?encrypt=true' : '';
    xhr.open('POST', `${API_BASE_URL}/api/files/upload${query}`);
    const token = getStoredToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      let payload: { file?: FileSummary; error?: { code?: string; message?: string } } | null = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && payload?.file) {
        resolve({ file: payload.file });
      } else {
        reject(
          new ApiError(
            xhr.status || 500,
            payload?.error?.code ?? 'UPLOAD_FAILED',
            payload?.error?.message ?? 'File upload failed',
          ),
        );
      }
    };

    xhr.onerror = () => {
      reject(new ApiError(0, 'NETWORK_ERROR', 'Network error while uploading file'));
    };

    xhr.send(formData);
  });
}

export async function downloadPublicShareFile(
  shareToken: string,
  filename: string,
  accessToken?: string,
): Promise<void> {
  const headers = new Headers();
  const userJwt = getStoredToken();
  if (userJwt) {
    headers.set('Authorization', `Bearer ${userJwt}`);
  }
  if (accessToken) {
    headers.set('X-Share-Access-Token', accessToken);
  }

  const res = await fetch(
    `${API_BASE_URL}/api/shares/public/${encodeURIComponent(shareToken)}/download`,
    {
      method: 'GET',
      headers,
    },
  );

  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const err = payload?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'DOWNLOAD_FAILED',
      err?.message ?? `Download failed with status ${res.status}`,
    );
  }

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(blobUrl);
}

export const api = {
  register: (data: { name: string; email: string; password: string }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  login: (data: { email: string; password: string }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  me: () => request<{ user: UserProfile }>('/api/auth/me'),

  updateProfile: (data: { name?: string; defaultSecurityLevel?: 1 | 2 | 3 | 4 | 5 }) =>
    request<{ user: UserProfile }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  changePassword: (data: { currentPassword: string; newPassword: string }) =>
    request<{ message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getDashboardOverview: () => request<DashboardOverview>('/api/dashboard/overview'),

  getNotifications: () =>
    request<{ notifications: SecurityNotification[] }>('/api/dashboard/notifications'),

  getAuditLogs: (options: { limit?: number; result?: 'success' | 'denied'; eventType?: string } = {}) => {
    const params = new URLSearchParams();
    params.set('limit', String(options.limit ?? 100));
    if (options.result) params.set('result', options.result);
    if (options.eventType) params.set('eventType', options.eventType);
    return request<{ logs: AccessLogEntry[] }>(`/api/dashboard/logs?${params.toString()}`);
  },

  listFiles: () => request<{ files: FileSummary[] }>('/api/files'),

  getFileSecurityDetails: (fileId: string) =>
    request<FileSecurityDetails>(`/api/files/${fileId}/security`),

  verifyFileIntegrity: (fileId: string) =>
    request<{ integrity: IntegrityCheckResult }>(`/api/files/${fileId}/verify`, {
      method: 'POST',
    }),

  encryptFile: (fileId: string) =>
    request<{ file: FileSummary }>(`/api/files/${fileId}/encrypt`, {
      method: 'POST',
    }),

  deleteFile: (fileId: string) =>
    request<{ message: string }>(`/api/files/${fileId}`, {
      method: 'DELETE',
    }),

  createShare: (data: CreateSharePayload) =>
    request<{ share: ShareSummary; shareToken: string; file: FileSummary }>('/api/shares', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  listShares: () => request<{ shares: ShareSummary[] }>('/api/shares'),

  revokeShare: (shareId: string) =>
    request<{ share: ShareSummary }>(`/api/shares/${shareId}/revoke`, {
      method: 'POST',
    }),

  resetShareLock: (shareId: string) =>
    request<{ share: ShareSummary }>(`/api/shares/${shareId}/reset-lock`, {
      method: 'POST',
    }),

  getPublicShare: (token: string) =>
    request<{ share: PublicShareMetadata }>(`/api/shares/public/${encodeURIComponent(token)}`),

  verifySharePassword: (token: string, password: string) =>
    request<{ accessToken: string; expiresInSeconds: number; integrityHash: string }>(
      `/api/shares/public/${encodeURIComponent(token)}/verify`,
      {
        method: 'POST',
        body: JSON.stringify({ password }),
      },
    ),

  downloadPublicShareFile,
};
