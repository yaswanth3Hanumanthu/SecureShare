import { Activity, Download, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { type AccessLogEntry, api, ApiError } from '@/api/client';
import { AppShell } from '@/components/AppShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { formatRelativeDate } from '@/lib/utils';

export function ActivityLogsPage() {
  const [logs, setLogs] = useState<AccessLogEntry[]>([]);
  const [filter, setFilter] = useState<'all' | 'success' | 'denied'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAuditLogs({
        limit: 150,
        result: filter === 'all' ? undefined : filter,
      });
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load audit logs');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const getFileName = (log: AccessLogEntry): string | null => {
    if (log.fileId && typeof log.fileId === 'object' && log.fileId.originalFilename) {
      return log.fileId.originalFilename;
    }
    if (typeof log.metadata?.originalFilename === 'string') {
      return log.metadata.originalFilename;
    }
    return null;
  };

  const getSecurityLevel = (log: AccessLogEntry): number | null => {
    if (log.shareId && typeof log.shareId === 'object' && log.shareId.securityLevel) {
      return log.shareId.securityLevel;
    }
    if (typeof log.metadata?.securityLevel === 'number') {
      return log.metadata.securityLevel;
    }
    return null;
  };

  const visibleLogs = logs.filter((log) => {
    if (!search.trim()) return true;
    const term = search.trim().toLowerCase();
    const file = getFileName(log)?.toLowerCase() ?? '';
    return (
      log.eventType.toLowerCase().includes(term) ||
      (log.reason?.toLowerCase().includes(term) ?? false) ||
      file.includes(term)
    );
  });

  const handleExportCsv = () => {
    const headers = ['Timestamp', 'Event', 'Result', 'SecurityLevel', 'File', 'Reason', 'IP'];
    const rows = visibleLogs.map((log) => [
      log.timestamp,
      log.eventType,
      log.result,
      String(getSecurityLevel(log) ?? ''),
      getFileName(log) ?? '',
      log.reason ?? '',
      log.ipAddress ?? '',
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `secureshare-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AppShell
      title="Activity & Audit Logs"
      subtitle="Cryptographic, access-control, and security monitoring ledger"
      actions={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={visibleLogs.length === 0}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={loadLogs} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </>
      }
    >
      {error && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <CardTitle>Audit Events ({visibleLogs.length})</CardTitle>
            <CardDescription>
              Tracks uploads, encryption, share creation, downloads, lockouts, and revocations
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter event, file, reason..."
                className="h-8.5 rounded-xl border border-slate-200 bg-white pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(['all', 'success', 'denied'] as const).map((tab) => (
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
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : visibleLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-12 text-center">
              <Activity className="h-8 w-8 text-slate-400" />
              <p className="mt-3 text-sm font-semibold text-slate-900">No matching events</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleLogs.map((log) => {
                const fileName = getFileName(log);
                const level = getSecurityLevel(log);
                const durationMs =
                  typeof log.metadata?.durationMs === 'number'
                    ? log.metadata.durationMs
                    : typeof log.metadata?.setupDurationMs === 'number'
                      ? log.metadata.setupDurationMs
                      : null;

                return (
                  <div
                    key={log.id}
                    className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold capitalize text-slate-900">
                          {log.eventType.replace(/_/g, ' ')}
                        </span>
                        <Badge tone={log.result === 'success' ? 'emerald' : 'red'}>
                          {log.result}
                        </Badge>
                        {level !== null && <Badge tone="blue">Level {level}</Badge>}
                        {fileName && (
                          <span className="text-xs font-medium text-slate-700">{fileName}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        {log.reason && (
                          <span className="text-red-600 font-medium">
                            Reason: {log.reason.replace(/_/g, ' ')}
                          </span>
                        )}
                        {log.actorUserId &&
                          typeof log.actorUserId === 'object' &&
                          log.actorUserId.email && <span>Actor: {log.actorUserId.email}</span>}
                        {log.ipAddress && <span>IP: {log.ipAddress}</span>}
                        {durationMs !== null && <span>Latency: {durationMs} ms</span>}
                      </div>
                    </div>
                    <span className="shrink-0 text-xs text-slate-400">
                      {formatRelativeDate(log.timestamp)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </AppShell>
  );
}
