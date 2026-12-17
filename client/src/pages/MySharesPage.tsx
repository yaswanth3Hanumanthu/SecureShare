import {
  Ban,
  Clock,
  Flame,
  KeyRound,
  Link2,
  Lock,
  ShieldAlert,
  Unlock,
  UploadCloud,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, type ShareSummary } from '@/api/client';
import { AppShell } from '@/components/AppShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatBytes, formatRelativeDate } from '@/lib/utils';

type FilterStatus = 'all' | 'active' | 'expired' | 'revoked';

export function MySharesPage() {
  const [shares, setShares] = useState<ShareSummary[]>([]);
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<ShareSummary | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [unlockingId, setUnlockingId] = useState<string | null>(null);

  const loadShares = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listShares();
      setShares(res.shares);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load shares');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShares();
  }, [loadShares]);

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await api.revokeShare(revokeTarget.id);
      setRevokeTarget(null);
      await loadShares();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to revoke share');
    } finally {
      setRevoking(false);
    }
  };

  const handleResetLock = async (share: ShareSummary) => {
    setUnlockingId(share.id);
    setError(null);
    try {
      await api.resetShareLock(share.id);
      await loadShares();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset lockout');
    } finally {
      setUnlockingId(null);
    }
  };

  const getStatus = (s: ShareSummary) => s.effectiveStatus ?? s.status;
  const filteredShares = shares.filter((s) => (filter === 'all' ? true : getStatus(s) === filter));

  return (
    <AppShell
      title="My Shared Files"
      subtitle="Monitor share policies, expiration windows, download limits, and brute-force lockouts"
      actions={
        <Link to="/upload">
          <Button size="sm">
            <UploadCloud className="h-3.5 w-3.5" />
            New Share
          </Button>
        </Link>
      }
    >
      {error && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle>Sharing Links ({filteredShares.length})</CardTitle>
            <CardDescription>
              Raw link tokens are hashed with SHA-256 and cannot be recovered after creation
            </CardDescription>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
            {(['all', 'active', 'expired', 'revoked'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize transition cursor-pointer ${
                  filter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : filteredShares.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-12 text-center">
              <Link2 className="h-8 w-8 text-slate-400" />
              <p className="mt-3 text-sm font-semibold text-slate-900">No shares in this view</p>
              <p className="mt-1 text-xs text-slate-500">
                Upload a file or select one from My Files to generate a Level 1–5 link.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredShares.map((share) => {
                const status = getStatus(share);
                return (
                  <div
                    key={share.id}
                    className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {share.fileId?.originalFilename ?? 'Deleted file'}
                        </p>
                        <Badge tone={share.securityLevel === 5 ? 'navy' : 'blue'}>
                          Level {share.securityLevel}
                        </Badge>
                        <Badge
                          tone={
                            status === 'active'
                              ? 'emerald'
                              : status === 'revoked'
                                ? 'red'
                                : 'amber'
                          }
                        >
                          {share.isLimitReached ? 'limit reached' : status}
                        </Badge>
                        {share.isLocked && (
                          <Badge tone="red">
                            <ShieldAlert className="h-3 w-3" />
                            Locked
                          </Badge>
                        )}
                        {(share.securityLevel === 3 || share.securityLevel === 5) && (
                          <Badge tone="navy">
                            <Lock className="h-3 w-3" />
                            AES-256-GCM
                          </Badge>
                        )}
                        {share.hasPassword && (
                          <Badge tone="blue">
                            <KeyRound className="h-3 w-3" />
                            Password
                          </Badge>
                        )}
                        {share.recipientRestrictions?.requireAuth && (
                          <Badge tone="neutral">
                            <UserCheck className="h-3 w-3" />
                            {share.recipientRestrictions.allowedEmails.length > 0
                              ? `${share.recipientRestrictions.allowedEmails.length} allowed`
                              : 'Auth Required'}
                          </Badge>
                        )}
                        {share.maxDownloads === 1 && (
                          <Badge tone="amber">
                            <Flame className="h-3 w-3" />
                            One-Time
                          </Badge>
                        )}
                        {share.expiresAt && (
                          <Badge tone={share.isTimeExpired ? 'red' : 'neutral'}>
                            <Clock className="h-3 w-3" />
                            {share.isTimeExpired
                              ? 'Expired'
                              : `Expires ${formatRelativeDate(share.expiresAt)}`}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {share.fileId?.fileSize ? `${formatBytes(share.fileId.fileSize)} · ` : ''}
                        Downloads:{' '}
                        <strong className="text-slate-700">
                          {share.downloadCount}
                          {share.maxDownloads ? ` / ${share.maxDownloads}` : ''}
                        </strong>{' '}
                        · Created {formatRelativeDate(share.createdAt)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {share.isLocked && status === 'active' && (
                        <Button
                          variant="outline"
                          size="sm"
                          loading={unlockingId === share.id}
                          onClick={() => handleResetLock(share)}
                        >
                          <Unlock className="h-3.5 w-3.5 text-emerald-600" />
                          Reset Lock
                        </Button>
                      )}
                      {status === 'active' && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                          onClick={() => setRevokeTarget(share)}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Revoke Access
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke sharing link?"
        description={`Recipients holding the link for "${revokeTarget?.fileId?.originalFilename ?? 'this file'}" will immediately be blocked from downloading it.`}
        confirmLabel="Revoke Link"
        loading={revoking}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
      />
    </AppShell>
  );
}
