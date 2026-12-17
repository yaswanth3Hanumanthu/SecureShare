import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Link2,
  Lock,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, type FileSummary } from '@/api/client';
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
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatBytes, formatRelativeDate } from '@/lib/utils';

export function MyFilesPage() {
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<FileSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [shareModalFile, setShareModalFile] = useState<FileSummary | null>(null);
  const [shareLevel, setShareLevel] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [level2Policy, setLevel2Policy] = useState<Level2PolicyValue>({
    password: '',
    requireAuth: false,
    allowedEmailsText: '',
  });
  const [level4Policy, setLevel4Policy] = useState<Level4PolicyValue>(defaultLevel4Policy);
  const [level5Policy, setLevel5Policy] = useState<Level5PolicyValue>(defaultLevel5Policy);
  const [modalError, setModalError] = useState<string | null>(null);
  const [creatingShare, setCreatingShare] = useState(false);

  const [newShareBanner, setNewShareBanner] = useState<{
    filename: string;
    level: number;
    url: string;
    token: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listFiles();
      setFiles(res.files);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load files');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const openShareModal = (file: FileSummary) => {
    setShareModalFile(file);
    setShareLevel(file.encryptionStatus === 'aes-256-gcm' ? 3 : 1);
    setLevel2Policy({ password: '', requireAuth: false, allowedEmailsText: '' });
    setLevel4Policy(defaultLevel4Policy());
    setLevel5Policy(defaultLevel5Policy());
    setModalError(null);
  };

  const handleCreateShare = async () => {
    if (!shareModalFile) return;
    setModalError(null);

    let extraShareData: Record<string, unknown> = {};

    if (shareLevel === 2) {
      const hasPassword = level2Policy.password.trim().length > 0;
      if (!hasPassword && !level2Policy.requireAuth) {
        setModalError('Level 2 requires a share password, recipient authentication, or both.');
        return;
      }
      if (hasPassword && level2Policy.password.trim().length < 4) {
        setModalError('Share password must be at least 4 characters.');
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
    } else if (shareLevel === 4) {
      const parsed = buildLevel4ShareOptions(level4Policy);
      if (!parsed.ok) {
        setModalError(parsed.error);
        return;
      }
      extraShareData = parsed.data;
    } else if (shareLevel === 5) {
      const parsed = buildLevel5ShareOptions(level5Policy);
      if (!parsed.ok) {
        setModalError(parsed.error);
        return;
      }
      extraShareData = parsed.data;
    }

    setCreatingShare(true);
    try {
      if (
        (shareLevel === 3 || shareLevel === 5) &&
        shareModalFile.encryptionStatus !== 'aes-256-gcm'
      ) {
        await api.encryptFile(shareModalFile.id);
      }

      const res = await api.createShare({
        fileId: shareModalFile.id,
        securityLevel: shareLevel,
        ...extraShareData,
      });
      setNewShareBanner({
        filename: shareModalFile.originalFilename,
        level: shareLevel,
        url: `${window.location.origin}/share/${res.shareToken}`,
        token: res.shareToken,
      });
      setShareModalFile(null);
      await loadFiles();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Failed to create sharing link');
    } finally {
      setCreatingShare(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteFile(deleteTarget.id);
      setDeleteTarget(null);
      await loadFiles();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete file');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = async () => {
    if (!newShareBanner) return;
    await navigator.clipboard.writeText(newShareBanner.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const needsEncryptionUpgrade =
    (shareLevel === 3 || shareLevel === 5) &&
    shareModalFile?.encryptionStatus !== 'aes-256-gcm';

  return (
    <AppShell
      title="My Files"
      subtitle="Manage uploaded files, encryption status, and sharing links"
      actions={
        <Link to="/upload">
          <Button size="sm">
            <UploadCloud className="h-3.5 w-3.5" />
            Upload File
          </Button>
        </Link>
      }
    >
      {error && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {newShareBanner && (
        <Card className="mb-6 border-emerald-200 bg-emerald-50/40 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-emerald-950">
                Level {newShareBanner.level} link created for {newShareBanner.filename}
              </p>
              <p className="mt-0.5 font-mono text-xs text-emerald-800 break-all">
                {newShareBanner.url}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleCopy}>
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Link to={`/share/${newShareBanner.token}`} target="_blank">
                <Button variant="secondary" size="sm">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Uploaded Files ({files.length})</CardTitle>
          <CardDescription>
            Inspect cryptographic metadata or generate Level 1–5 sharing links
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : files.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-12 text-center">
              <FileText className="h-8 w-8 text-slate-400" />
              <p className="mt-3 text-sm font-semibold text-slate-900">No files uploaded yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Upload your first file to generate a Level 1–5 sharing link.
              </p>
              <Link to="/upload" className="mt-4">
                <Button size="sm">Upload &amp; Share</Button>
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {files.map((file) => (
                <div
                  key={file.id}
                  className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {file.originalFilename}
                      </p>
                      <Badge tone={file.encryptionStatus === 'aes-256-gcm' ? 'navy' : 'neutral'}>
                        {file.encryptionStatus === 'aes-256-gcm' ? (
                          <>
                            <Lock className="h-3 w-3" />
                            AES-256-GCM
                          </>
                        ) : (
                          'Standard'
                        )}
                      </Badge>
                      {(file.activeSharesCount ?? 0) > 0 && (
                        <Badge tone="emerald">{file.activeSharesCount} active share</Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {formatBytes(file.fileSize)} · {file.mimeType} · {formatRelativeDate(file.createdAt)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">
                      SHA-256: {file.integrityHash.slice(0, 24)}...
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Link to={`/files/${file.id}/security`}>
                      <Button variant="outline" size="sm">
                        <ShieldCheck className="h-3.5 w-3.5 text-[#1D6BFF]" />
                        Security
                      </Button>
                    </Link>
                    <Button variant="outline" size="sm" onClick={() => openShareModal(file)}>
                      <Link2 className="h-3.5 w-3.5" />
                      Create Link
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => setDeleteTarget(file)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Share Policy Modal */}
      {shareModalFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={creatingShare ? undefined : () => setShareModalFile(null)}
          />
          <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Create Sharing Link
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {shareModalFile.originalFilename} ({formatBytes(shareModalFile.fileSize)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareModalFile(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {modalError}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(
                [
                  { l: 1, title: 'Level 1', sub: 'Basic' },
                  { l: 2, title: 'Level 2', sub: 'Protected' },
                  { l: 3, title: 'Level 3', sub: 'Encrypted' },
                  { l: 4, title: 'Level 4', sub: 'Temporary' },
                  { l: 5, title: 'Level 5', sub: 'Maximum' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.l}
                  type="button"
                  onClick={() => {
                    setShareLevel(opt.l);
                    setModalError(null);
                  }}
                  className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                    shareLevel === opt.l
                      ? 'border-[#1D6BFF] bg-blue-50/75 ring-2 ring-blue-500/15'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">{opt.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{opt.sub}</p>
                </button>
              ))}
            </div>

            {shareLevel === 2 && (
              <div className="mt-4">
                <Level2PolicyFields value={level2Policy} onChange={setLevel2Policy} />
              </div>
            )}

            {shareLevel === 3 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                {shareModalFile.encryptionStatus === 'aes-256-gcm'
                  ? 'This file is already encrypted with AES-256-GCM. Recipients will receive on-the-fly decrypted and verified streams.'
                  : 'This file is currently unencrypted. Clicking Generate Link will encrypt it at rest using AES-256-GCM before creating the Level 3 share.'}
              </div>
            )}

            {shareLevel === 4 && (
              <div className="mt-4">
                <Level4PolicyFields value={level4Policy} onChange={setLevel4Policy} />
              </div>
            )}

            {shareLevel === 5 && (
              <div className="mt-4 space-y-3">
                {needsEncryptionUpgrade && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-900">
                    This file will be automatically encrypted with <strong>AES-256-GCM</strong>{' '}
                    before creating the Level 5 share.
                  </div>
                )}
                <Level5PolicyFields value={level5Policy} onChange={setLevel5Policy} />
              </div>
            )}

            <div className="mt-6 flex justify-end gap-2.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShareModalFile(null)}
                disabled={creatingShare}
              >
                Cancel
              </Button>
              <Button size="sm" onClick={handleCreateShare} loading={creatingShare}>
                {needsEncryptionUpgrade ? 'Encrypt & Generate Link' : 'Generate Link'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete file permanently?"
        description={`This will permanently remove "${deleteTarget?.originalFilename ?? ''}" from storage and revoke any active share links pointing to it.`}
        confirmLabel="Delete File"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </AppShell>
  );
}
