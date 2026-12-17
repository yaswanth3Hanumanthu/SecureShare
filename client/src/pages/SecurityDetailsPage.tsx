import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api,
  ApiError,
  type FileSecurityDetails,
  type IntegrityCheckResult,
} from '@/api/client';
import { AppShell } from '@/components/AppShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { formatBytes, formatRelativeDate } from '@/lib/utils';

export function SecurityDetailsPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [details, setDetails] = useState<FileSecurityDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [verifying, setVerifying] = useState(false);
  const [integrityResult, setIntegrityResult] = useState<IntegrityCheckResult | null>(null);

  const [encrypting, setEncrypting] = useState(false);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getFileSecurityDetails(id);
      setDetails(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load security details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const handleVerifyIntegrity = async () => {
    setVerifying(true);
    setError(null);
    try {
      const res = await api.verifyFileIntegrity(id);
      setIntegrityResult(res.integrity);
      await loadDetails();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Integrity verification failed');
    } finally {
      setVerifying(false);
    }
  };

  const handleEncrypt = async () => {
    setEncrypting(true);
    setError(null);
    try {
      await api.encryptFile(id);
      setIntegrityResult(null);
      await loadDetails();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Encryption failed');
    } finally {
      setEncrypting(false);
    }
  };

  return (
    <AppShell
      title="Security Details"
      subtitle="Cryptographic protection, key management metadata, integrity status, and audit logs"
      actions={
        <Link to="/files">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Files
          </Button>
        </Link>
      }
    >
      {error && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-36 animate-pulse rounded-2xl bg-slate-200/70" />
          <div className="h-56 animate-pulse rounded-2xl bg-slate-200/70" />
        </div>
      ) : details ? (
        <div className="space-y-6">
          {/* File & Encryption Summary */}
          <Card className="p-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {details.file.originalFilename}
                  </h2>
                  <Badge
                    tone={details.file.encryptionStatus === 'aes-256-gcm' ? 'navy' : 'neutral'}
                  >
                    {details.file.encryptionStatus === 'aes-256-gcm'
                      ? 'AES-256-GCM Encrypted'
                      : 'Unencrypted at Rest'}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {formatBytes(details.file.fileSize)} · {details.file.mimeType} · Provider:{' '}
                  <strong className="uppercase">{details.file.storageProvider ?? 'local'}</strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {details.file.encryptionStatus !== 'aes-256-gcm' && (
                  <Button variant="secondary" size="sm" onClick={handleEncrypt} loading={encrypting}>
                    <Lock className="h-3.5 w-3.5" />
                    Encrypt at Rest
                  </Button>
                )}
                <Button size="sm" onClick={handleVerifyIntegrity} loading={verifying}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verify Integrity
                </Button>
              </div>
            </div>

            {integrityResult && (
              <div
                className={`mt-5 flex flex-col gap-1.5 rounded-2xl border p-4 text-xs ${
                  integrityResult.verified
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  {integrityResult.verified ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                  )}
                  {integrityResult.verified
                    ? 'Cryptographic Verification Passed'
                    : 'Integrity Verification Failed'}
                  <span className="ml-auto font-mono font-normal">
                    {integrityResult.durationMs} ms
                  </span>
                </div>
                <p>
                  GCM Auth Tag:{' '}
                  <strong>
                    {integrityResult.gcmAuthenticated === null
                      ? 'N/A (unencrypted)'
                      : integrityResult.gcmAuthenticated
                        ? 'Authenticated'
                        : 'Failed'}
                  </strong>{' '}
                  · SHA-256:{' '}
                  <strong>{integrityResult.sha256Matches ? 'Exact Match' : 'Mismatch'}</strong>
                </p>
                {integrityResult.error && (
                  <p className="font-medium text-red-700">{integrityResult.error}</p>
                )}
              </div>
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Cryptographic Metadata */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#1D6BFF]" />
                  Cryptographic &amp; Key Metadata
                </CardTitle>
                <CardDescription>
                  Envelope key material is wrapped separately in the EncryptionKeys collection
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="font-semibold text-slate-700">SHA-256 Plaintext Digest</span>
                  <p className="mt-1 font-mono text-slate-600 break-all">
                    {details.file.integrityHash}
                  </p>
                </div>

                {details.file.encryptionStatus === 'aes-256-gcm' && details.file.encryptionMetadata ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <span className="font-semibold text-slate-700">Cipher Algorithm</span>
                        <p className="mt-1 font-mono text-slate-900">
                          {details.file.encryptionMetadata.algorithm}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <span className="font-semibold text-slate-700">KMS Provider</span>
                        <p className="mt-1 font-mono text-slate-900">
                          {details.encryptionKey?.kmsProvider ?? 'local-master'}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="font-semibold text-slate-700">Unique Nonce (96-bit IV)</span>
                      <p className="mt-1 font-mono text-slate-600 break-all">
                        {details.file.encryptionMetadata.iv}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="font-semibold text-slate-700">GCM Authentication Tag</span>
                      <p className="mt-1 font-mono text-slate-600 break-all">
                        {details.file.encryptionMetadata.authTag}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="font-semibold text-slate-700">Wrapped Key Reference</span>
                      <p className="mt-1 font-mono text-slate-600 break-all">
                        {details.file.encryptionMetadata.keyId}
                      </p>
                    </div>
                  </>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-slate-500">
                    No encryption key record exists for this file. Click &ldquo;Encrypt at Rest&rdquo;
                    above to wrap it with AES-256-GCM.
                  </p>
                )}
              </CardContent>
            </Card>

            {/* File Audit Logs */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#1D6BFF]" />
                  File Security Events ({details.logs.length})
                </CardTitle>
                <CardDescription>Recent operations recorded for this file</CardDescription>
              </CardHeader>
              <CardContent>
                {details.logs.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No events recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {details.logs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5"
                      >
                        <div>
                          <p className="text-xs font-semibold capitalize text-slate-800">
                            {log.eventType.replace(/_/g, ' ')}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatRelativeDate(log.timestamp)}
                          </p>
                        </div>
                        <Badge tone={log.result === 'success' ? 'emerald' : 'red'}>
                          {log.result}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
