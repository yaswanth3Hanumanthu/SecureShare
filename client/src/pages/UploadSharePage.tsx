import {
  Check,
  Copy,
  ExternalLink,
  FileUp,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  Timer,
  UploadCloud,
} from 'lucide-react';
import { type DragEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  api,
  ApiError,
  type FileSummary,
  type ShareSummary,
  uploadFileWithProgress,
} from '@/api/client';
import { AppShell } from '@/components/AppShell';
import {
  Level2PolicyFields,
  type Level2PolicyValue,
  parseAllowedEmails,
} from '@/components/Level2PolicyFields';
import {
  buildLevel4ShareOptions,
  defaultLevel4Policy,
  Level4PolicyFields,
  type Level4PolicyValue,
} from '@/components/Level4PolicyFields';
import {
  buildLevel5ShareOptions,
  defaultLevel5Policy,
  Level5PolicyFields,
  type Level5PolicyValue,
} from '@/components/Level5PolicyFields';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';
import { cn, formatBytes, formatRelativeDate } from '@/lib/utils';

const levels = [
  {
    level: 1 as const,
    name: 'Level 1 · Basic Sharing',
    desc: 'Unique random share link, public recipient download, and instant owner revocation.',
    icon: Shield,
    enabled: true,
  },
  {
    level: 2 as const,
    name: 'Level 2 · Protected Sharing',
    desc: 'Argon2id password protection and optional recipient authentication.',
    icon: KeyRound,
    enabled: true,
  },
  {
    level: 3 as const,
    name: 'Level 3 · Encrypted Sharing',
    desc: 'AES-256-GCM encryption at rest with envelope key management and SHA-256 verification.',
    icon: Lock,
    enabled: true,
  },
  {
    level: 4 as const,
    name: 'Level 4 · Time-Controlled',
    desc: 'Custom expiry time, atomic maximum download count, and one-time download option.',
    icon: Timer,
    enabled: true,
  },
  {
    level: 5 as const,
    name: 'Level 5 · Advanced Secure',
    desc: 'AES-256-GCM + strong password + brute-force lock + recipient auth + expiry + atomic limits.',
    icon: ShieldCheck,
    enabled: true,
  },
];

export function UploadSharePage() {
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [securityLevel, setSecurityLevel] = useState<1 | 2 | 3 | 4 | 5>(
    user?.defaultSecurityLevel ?? 1,
  );
  const [level2Policy, setLevel2Policy] = useState<Level2PolicyValue>({
    password: '',
    requireAuth: false,
    allowedEmailsText: '',
  });
  const [level4Policy, setLevel4Policy] = useState<Level4PolicyValue>(defaultLevel4Policy);
  const [level5Policy, setLevel5Policy] = useState<Level5PolicyValue>(defaultLevel5Policy);
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createdResult, setCreatedResult] = useState<{
    file: FileSummary;
    share: ShareSummary;
    shareUrl: string;
    shareToken: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setError(null);
    setCreatedResult(null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    handleFilePicked(file);
  };

  const handleUploadAndShare = async () => {
    if (!selectedFile) return;

    let extraShareData: Record<string, unknown> = {};

    if (securityLevel === 2) {
      const hasPassword = level2Policy.password.trim().length > 0;
      if (!hasPassword && !level2Policy.requireAuth) {
        setError(
          'Level 2 requires either a share password, recipient authentication, or both.',
        );
        return;
      }
      if (hasPassword && level2Policy.password.trim().length < 4) {
        setError('Share password must be at least 4 characters.');
        return;
      }
      extraShareData = {
        password: level2Policy.password.trim() || undefined,
        recipientRestrictions: {
          requireAuth: level2Policy.requireAuth,
          allowedEmails: level2Policy.requireAuth
            ? parseAllowedEmails(level2Policy.allowedEmailsText)
            : [],
        },
      };
    } else if (securityLevel === 4) {
      const parsed = buildLevel4ShareOptions(level4Policy);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      extraShareData = parsed.data;
    } else if (securityLevel === 5) {
      const parsed = buildLevel5ShareOptions(level5Policy);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      extraShareData = parsed.data;
    }

    setUploading(true);
    setProgress(0);
    setError(null);

    const requiresEncryption = securityLevel === 3 || securityLevel === 5;

    try {
      const uploadRes = await uploadFileWithProgress(selectedFile, setProgress, {
        encrypt: requiresEncryption,
      });
      const shareRes = await api.createShare({
        fileId: uploadRes.file.id,
        securityLevel,
        ...extraShareData,
      });

      const shareUrl = `${window.location.origin}/share/${shareRes.shareToken}`;
      setCreatedResult({
        file: uploadRes.file,
        share: shareRes.share,
        shareUrl,
        shareToken: shareRes.shareToken,
      });
      setSelectedFile(null);
      setLevel2Policy({ password: '', requireAuth: false, allowedEmailsText: '' });
      setLevel4Policy(defaultLevel4Policy());
      setLevel5Policy(defaultLevel5Policy());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload or share creation failed');
    } finally {
      setUploading(false);
    }
  };

  const handleCopy = async () => {
    if (!createdResult) return;
    await navigator.clipboard.writeText(createdResult.shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const levelLabel = levels.find((l) => l.level === securityLevel)?.name ?? 'Level 1';
  const requiresEncryption = securityLevel === 3 || securityLevel === 5;

  return (
    <AppShell
      title="Upload & Share"
      subtitle="Upload a file and configure a backend-enforced sharing policy"
    >
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Left: File Dropzone & Policy Options */}
        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader>
              <CardTitle>1. Select File &amp; Configure Policy</CardTitle>
              <CardDescription>
                Streamed directly to your configured storage provider with SHA-256 integrity hashing
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => !uploading && inputRef.current?.click()}
                className={cn(
                  'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition cursor-pointer',
                  dragging
                    ? 'border-[#1D6BFF] bg-blue-50/70'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50',
                )}
              >
                <input
                  ref={inputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
                />
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <UploadCloud className="h-6 w-6 text-[#1D6BFF]" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-900">
                  {selectedFile ? selectedFile.name : 'Drag & drop a file here, or click to browse'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {selectedFile
                    ? `${formatBytes(selectedFile.size)} · ${selectedFile.type || 'application/octet-stream'}`
                    : 'Supports up to 500 MB streaming upload'}
                </p>
              </div>

              {securityLevel === 2 && (
                <Level2PolicyFields value={level2Policy} onChange={setLevel2Policy} />
              )}

              {securityLevel === 3 && (
                <div className="rounded-2xl border border-slate-200 bg-slate-900 p-4 text-white">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Lock className="h-4 w-4 text-blue-400" />
                    AES-256-GCM Server-Managed Encryption at Rest
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    The file stream is encrypted with a unique 96-bit nonce and random 256-bit Data
                    Encryption Key (DEK), wrapped via the Master Key and stored separately from
                    encrypted bytes. Integrity is verified using both the GCM authentication tag and
                    SHA-256.
                  </p>
                </div>
              )}

              {securityLevel === 4 && (
                <Level4PolicyFields value={level4Policy} onChange={setLevel4Policy} />
              )}

              {securityLevel === 5 && (
                <Level5PolicyFields value={level5Policy} onChange={setLevel5Policy} />
              )}

              {uploading && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                    <span>
                      {requiresEncryption
                        ? 'Encrypting with AES-256-GCM & streaming...'
                        : 'Uploading & computing SHA-256...'}
                    </span>
                    <span>{progress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[#1D6BFF] transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Selected policy: <strong className="text-slate-800">{levelLabel}</strong>
                </span>
                <Button
                  onClick={handleUploadAndShare}
                  disabled={!selectedFile || uploading}
                  loading={uploading}
                >
                  <FileUp className="h-4 w-4" />
                  {requiresEncryption ? 'Encrypt, Upload & Share' : 'Upload & Generate Link'}
                </Button>
              </div>
            </CardContent>
          </Card>

          {createdResult && (
            <Card className="border-emerald-200/80 bg-emerald-50/30">
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-emerald-950">Share Link Ready</CardTitle>
                  <CardDescription>
                    {createdResult.file.originalFilename} ({formatBytes(createdResult.file.fileSize)})
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="emerald">Level {createdResult.share.securityLevel} Active</Badge>
                  {createdResult.file.encryptionStatus === 'aes-256-gcm' && (
                    <Badge tone="navy">AES-256-GCM</Badge>
                  )}
                  {createdResult.share.hasPassword && <Badge tone="blue">Password Protected</Badge>}
                  {createdResult.share.recipientRestrictions?.requireAuth && (
                    <Badge tone="navy">Recipient Auth</Badge>
                  )}
                  {createdResult.share.maxDownloads && (
                    <Badge tone="amber">
                      {createdResult.share.maxDownloads === 1
                        ? 'One-Time Download'
                        : `Max ${createdResult.share.maxDownloads} Downloads`}
                    </Badge>
                  )}
                  {createdResult.share.expiresAt && (
                    <Badge tone="neutral">
                      Expires {formatRelativeDate(createdResult.share.expiresAt)}
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    readOnly
                    value={createdResult.shareUrl}
                    className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-mono text-slate-800"
                  />
                  <Button variant="outline" size="md" onClick={handleCopy}>
                    {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'Copied' : 'Copy Link'}
                  </Button>
                  <Link to={`/share/${createdResult.shareToken}`} target="_blank">
                    <Button variant="secondary" size="md">
                      <ExternalLink className="h-4 w-4" />
                      Open
                    </Button>
                  </Link>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3 text-xs text-slate-600">
                  <div>
                    <span className="font-semibold text-slate-800">SHA-256 Integrity:</span>{' '}
                    <span className="font-mono break-all">{createdResult.file.integrityHash}</span>
                  </div>
                  <Link
                    to={`/files/${createdResult.file.id}/security`}
                    className="font-semibold text-[#1D6BFF] hover:underline shrink-0"
                  >
                    Security Details →
                  </Link>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: 5 Security Levels Selector */}
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>2. Security Level</CardTitle>
              <CardDescription>
                Choose a protection profile enforced by the backend Policy Engine
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {levels.map((lvl) => {
                const Icon = lvl.icon;
                const selected = securityLevel === lvl.level;
                return (
                  <button
                    key={lvl.level}
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      setSecurityLevel(lvl.level);
                      setError(null);
                    }}
                    className={cn(
                      'w-full rounded-xl border p-3.5 text-left transition cursor-pointer',
                      selected
                        ? 'border-[#1D6BFF] bg-blue-50/75 ring-2 ring-blue-500/15'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={cn(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                            selected ? 'bg-[#1D6BFF] text-white' : 'bg-slate-200/80 text-slate-600',
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <span className="text-xs font-bold text-slate-900">{lvl.name}</span>
                      </div>
                      <Badge tone={selected ? 'blue' : lvl.level === 5 ? 'navy' : 'emerald'}>
                        {selected ? 'Selected' : lvl.level === 5 ? 'Maximum' : 'Active'}
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">{lvl.desc}</p>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
