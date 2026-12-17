import {
  Activity,
  Clock,
  Files,
  Link2,
  Lock,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, type DashboardOverview } from '@/api/client';
import { AppShell } from '@/components/AppShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { formatBytes, formatRelativeDate } from '@/lib/utils';

export function DashboardPage() {
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDashboardOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dashboard overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const stats = overview?.stats ?? {
    totalFiles: 0,
    activeShares: 0,
    encryptedFiles: 0,
    expiringShares: 0,
  };

  const statCards = [
    {
      label: 'Total Files',
      value: stats.totalFiles,
      icon: Files,
      accent: 'bg-blue-50 text-[#1D6BFF]',
      hint: 'Stored across configured provider',
    },
    {
      label: 'Active Shares',
      value: stats.activeShares,
      icon: Link2,
      accent: 'bg-emerald-50 text-emerald-600',
      hint: 'Currently accessible links',
    },
    {
      label: 'Encrypted Files',
      value: stats.encryptedFiles,
      icon: Lock,
      accent: 'bg-slate-900 text-white',
      hint: 'AES-256-GCM protected',
    },
    {
      label: 'Expiring Shares',
      value: stats.expiringShares,
      icon: Clock,
      accent: 'bg-amber-50 text-amber-600',
      hint: 'Expiring within 24 hours',
    },
  ];

  return (
    <AppShell
      title="Dashboard"
      subtitle="Live overview from your SecureShare database"
      actions={
        <>
          <Button variant="outline" size="sm" onClick={loadOverview} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Link to="/upload">
            <Button size="sm">
              <UploadCloud className="h-3.5 w-3.5" />
              Upload File
            </Button>
          </Link>
        </>
      }
    >
      {error && (
        <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label} className="p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">{item.label}</p>
                  <p className="font-display mt-2 text-3xl font-extrabold text-slate-900">
                    {loading ? '—' : item.value}
                  </p>
                </div>
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.accent}`}>
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-400">{item.hint}</p>
            </Card>
          );
        })}
      </div>

      {/* Main Grid */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        {/* Recent Uploads & Recent Shares */}
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Recent Uploads</CardTitle>
                <CardDescription>Files uploaded to your private storage bucket</CardDescription>
              </div>
              <Link to="/files">
                <Button variant="outline" size="sm">
                  View all
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
                  ))}
                </div>
              ) : !overview || overview.recentFiles.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-10 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-xs border border-slate-200">
                    <UploadCloud className="h-6 w-6 text-[#1D6BFF]" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-900">No files uploaded yet</p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    Upload a file to store it with a SHA-256 fingerprint and generate a configurable
                    sharing link.
                  </p>
                  <Link to="/upload" className="mt-4">
                    <Button size="sm">Upload &amp; Share File</Button>
                  </Link>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {overview.recentFiles.map((file) => (
                    <div key={file.id} className="flex items-center justify-between py-3">
                      <div className="min-w-0">
                        <Link
                          to={`/files/${file.id}/security`}
                          className="truncate text-sm font-medium text-slate-900 hover:text-[#1D6BFF]"
                        >
                          {file.originalFilename}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {formatBytes(file.fileSize)} · {formatRelativeDate(file.createdAt)}
                        </p>
                      </div>
                      <Badge tone={file.encryptionStatus === 'aes-256-gcm' ? 'navy' : 'neutral'}>
                        {file.encryptionStatus === 'aes-256-gcm' ? 'AES-256-GCM' : 'Standard'}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Recent Sharing Links</CardTitle>
                <CardDescription>Live policies, download counters, and expiry status</CardDescription>
              </div>
              <Link to="/shares">
                <Button variant="outline" size="sm">
                  Manage Shares
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-3">
                  {[1, 2].map((n) => (
                    <div key={n} className="h-12 animate-pulse rounded-xl bg-slate-100" />
                  ))}
                </div>
              ) : !overview || overview.recentShares.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No sharing links created yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {overview.recentShares.map((share) => {
                    const status = share.effectiveStatus ?? share.status;
                    return (
                      <div key={share.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {share.fileId?.originalFilename ?? 'Deleted file'}
                          </p>
                          <p className="text-xs text-slate-500">
                            Level {share.securityLevel} · {share.downloadCount}
                            {share.maxDownloads ? ` / ${share.maxDownloads}` : ''} downloads
                            {share.expiresAt ? ` · Expires ${formatRelativeDate(share.expiresAt)}` : ''}
                          </p>
                        </div>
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
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Recent Security Events */}
        <Card className="h-fit">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Security Events</CardTitle>
              <Activity className="h-4 w-4 text-slate-400" />
            </div>
            <CardDescription>Live audit log from MongoDB</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-12 animate-pulse rounded-xl bg-slate-100" />
                ))}
              </div>
            ) : !overview || overview.recentEvents.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No security events yet.</p>
            ) : (
              <div className="space-y-2.5">
                {overview.recentEvents.map((event) => (
                  <div
                    key={event.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-800">
                        {event.eventType.replace(/_/g, ' ')}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatRelativeDate(event.timestamp)}
                      </p>
                    </div>
                    <Badge tone={event.result === 'success' ? 'emerald' : 'red'}>
                      {event.result}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <ShieldCheck className="h-4 w-4 text-[#1D6BFF]" />
                Audit Privacy Guarantee
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Passwords, share tokens, and encryption keys are never written to audit logs.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
