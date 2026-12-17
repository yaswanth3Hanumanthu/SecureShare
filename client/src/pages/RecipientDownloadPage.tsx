import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Flame,
  KeyRound,
  Lock,
  LogIn,
  Shield,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, type PublicShareMetadata } from '@/api/client';
import { BrandLogo, BrandMark } from '@/components/BrandLogo';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/context/AuthContext';
import { formatBytes, formatRelativeDate } from '@/lib/utils';

export function RecipientDownloadPage() {
  const { token = '' } = useParams<{ token: string }>();
  const { user, logout } = useAuth();

  const [share, setShare] = useState<PublicShareMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{ code: string; message: string } | null>(null);

  const [password, setPassword] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [unlockedHash, setUnlockedHash] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const loadMetadata = useCallback(async () => {
    setLoading(true);
    setErrorState(null);
    try {
      const res = await api.getPublicShare(token);
      setShare(res.share);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorState({ code: err.code, message: err.message });
      } else {
        setErrorState({ code: 'UNAVAILABLE', message: 'Unable to verify this sharing link.' });
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    setAccessToken(null);
    setUnlockedHash(null);
    setPassword('');
    setVerifyError(null);
    setDownloadError(null);
    void loadMetadata();
  }, [loadMetadata, user?.id]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    setVerifying(true);
    try {
      const res = await api.verifySharePassword(token, password);
      setAccessToken(res.accessToken);
      setUnlockedHash(res.integrityHash);
      setPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'SHARE_LOCKED') {
          await loadMetadata();
        }
        setVerifyError(err.message);
      } else {
        setVerifyError('Password verification failed');
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleDownload = async () => {
    if (!share) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      await api.downloadPublicShareFile(
        token,
        share.file.originalFilename,
        accessToken ?? undefined,
      );
      if (share.maxDownloads !== null) {
        await loadMetadata();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'INVALID_SHARE_ACCESS_TOKEN' || err.code === 'SHARE_PASSWORD_REQUIRED') {
          setAccessToken(null);
        }
        if (
          err.code === 'SHARE_EXPIRED' ||
          err.code === 'DOWNLOAD_LIMIT_REACHED' ||
          err.code === 'SHARE_REVOKED'
        ) {
          setErrorState({ code: err.code, message: err.message });
          setShare(null);
          return;
        }
        if (err.code === 'SHARE_LOCKED') {
          await loadMetadata();
        }
        setDownloadError(err.message);
      } else {
        setDownloadError('Download failed. Please try again.');
      }
    } finally {
      setDownloading(false);
    }
  };

  const redirectPath = `/share/${encodeURIComponent(token)}`;
  const isLocked = Boolean(share?.isLocked);
  const needsSignIn = Boolean(share && !isLocked && share.requiresAuth && !share.isRecipientAuthenticated);
  const notAuthorized = Boolean(
    share &&
      !isLocked &&
      share.requiresAuth &&
      share.isRecipientAuthenticated &&
      !share.isRecipientAuthorized,
  );
  const needsPasswordUnlock = Boolean(
    share && !isLocked && !needsSignIn && !notAuthorized && share.requiresPassword && !accessToken,
  );
  const canDownload = Boolean(
    share && !isLocked && !needsSignIn && !notAuthorized && (!share.requiresPassword || accessToken),
  );

  const levelName =
    share?.securityLevel === 1
      ? 'Basic Sharing'
      : share?.securityLevel === 2
        ? 'Protected Sharing'
        : share?.securityLevel === 3
          ? 'Encrypted Sharing'
          : share?.securityLevel === 4
            ? 'Time-Controlled'
            : 'Advanced Secure';

  const displayIntegrityHash = unlockedHash ?? share?.file.integrityHash ?? null;

  return (
    <div className="min-h-screen bg-dot-matrix flex flex-col justify-between p-4 sm:p-8">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link to="/">
          <BrandLogo />
        </Link>
        <Badge tone="blue">
          <Shield className="h-3 w-3" />
          Protected by Policy Engine
        </Badge>
      </div>

      <div className="mx-auto my-10 w-full max-w-lg">
        {loading ? (
          <Card className="p-8 text-center">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-3 border-[#1D6BFF] border-t-transparent" />
            <p className="mt-4 text-sm font-medium text-slate-600">
              Verifying sharing policy...
            </p>
          </Card>
        ) : errorState ? (
          <Card className="p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
              {errorState.code === 'SHARE_REVOKED' ? (
                <ShieldAlert className="h-6 w-6" />
              ) : errorState.code === 'SHARE_EXPIRED' ? (
                <Clock className="h-6 w-6" />
              ) : (
                <AlertCircle className="h-6 w-6" />
              )}
            </div>
            <div className="mt-4">
              <Badge tone="red">{errorState.code.replace(/_/g, ' ')}</Badge>
            </div>
            <h1 className="font-display mt-3 text-xl font-bold text-slate-900">
              {errorState.code === 'SHARE_EXPIRED'
                ? 'Sharing Link Expired'
                : errorState.code === 'DOWNLOAD_LIMIT_REACHED'
                  ? 'Download Limit Reached'
                  : 'Link Unavailable'}
            </h1>
            <p className="mt-2 text-sm text-slate-600">{errorState.message}</p>
            <Link to="/" className="mt-6 inline-block">
              <Button variant="outline" size="sm">
                Go to SecureShare
              </Button>
            </Link>
          </Card>
        ) : share ? (
          <Card className="p-7 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <BrandMark size="md" />
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={share.securityLevel === 5 ? 'navy' : 'blue'}>
                  Level {share.securityLevel} · {levelName}
                </Badge>
                {share.file.encryptionStatus === 'aes-256-gcm' && (
                  <Badge tone="navy">
                    <Lock className="h-3 w-3" />
                    AES-256-GCM
                  </Badge>
                )}
                {share.requiresPassword && (
                  <Badge tone="blue">
                    <KeyRound className="h-3 w-3" />
                    Password
                  </Badge>
                )}
                {share.requiresAuth && (
                  <Badge tone="amber">
                    <UserCheck className="h-3 w-3" />
                    Auth Required
                  </Badge>
                )}
              </div>
            </div>

            <h1 className="font-display mt-5 break-words text-xl font-bold text-slate-900">
              {share.file.originalFilename}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {formatBytes(share.file.fileSize)} · {share.file.mimeType} · Shared{' '}
              {formatRelativeDate(share.createdAt)}
            </p>

            {/* Level 4 / 5 Time & Download Constraints Banner */}
            {(share.expiresAt || share.maxDownloads !== null) && (
              <div className="mt-4 flex flex-wrap gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
                {share.maxDownloads === 1 ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Flame className="h-3.5 w-3.5 text-amber-600" />
                    One-time download link (1 download remaining)
                  </span>
                ) : share.maxDownloads !== null ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Download className="h-3.5 w-3.5 text-amber-600" />
                    {share.remainingDownloads} of {share.maxDownloads} downloads remaining
                  </span>
                ) : null}
                {share.expiresAt && (
                  <span className="inline-flex items-center gap-1.5 text-amber-900">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    Expires {formatRelativeDate(share.expiresAt)}
                  </span>
                )}
              </div>
            )}

            {/* Brute-force lockout state */}
            {isLocked && (
              <div className="mt-6 rounded-2xl border border-red-200 bg-red-50/90 p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-red-900">
                  <ShieldAlert className="h-4 w-4 text-red-600" />
                  Temporarily Locked for Security
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-red-800">
                  Too many incorrect password attempts were made on this link. Access is paused
                  until {share.lockedUntil ? formatRelativeDate(share.lockedUntil) : 'later'}, or
                  until the owner resets the lock.
                </p>
              </div>
            )}

            {/* Step A: Recipient Sign-In Required */}
            {needsSignIn && (
              <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                  <LogIn className="h-4 w-4 text-amber-700" />
                  Recipient Authentication Required
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-amber-900/85">
                  The file owner enabled recipient authentication for this link. Sign in with an
                  authorized SecureShare account to continue.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link to={`/login?redirect=${encodeURIComponent(redirectPath)}`}>
                    <Button size="sm">Sign in to Continue</Button>
                  </Link>
                  <Link to={`/register?redirect=${encodeURIComponent(redirectPath)}`}>
                    <Button variant="outline" size="sm">
                      Create Account
                    </Button>
                  </Link>
                </div>
              </div>
            )}

            {/* Step B: Signed in but not in Allowed Emails */}
            {notAuthorized && (
              <div className="mt-6 rounded-2xl border border-red-200 bg-red-50/80 p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-red-900">
                  <ShieldAlert className="h-4 w-4 text-red-600" />
                  Account Not Authorized
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-red-800">
                  You are currently signed in as <strong>{user?.email}</strong>, which is not on
                  the sender&apos;s allowed recipient list.
                </p>
                <div className="mt-4">
                  <Button variant="outline" size="sm" onClick={() => logout()}>
                    Sign in with another account
                  </Button>
                </div>
              </div>
            )}

            {/* Step C: Share Password Unlock */}
            {needsPasswordUnlock && (
              <form
                onSubmit={handleUnlock}
                className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <KeyRound className="h-4 w-4 text-[#1D6BFF]" />
                  Enter Share Password to Unlock
                </div>

                {verifyError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {verifyError}
                  </div>
                )}

                <Input
                  id="share-password"
                  type="password"
                  placeholder="Enter password provided by sender"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />

                <Button type="submit" className="w-full" loading={verifying}>
                  Verify &amp; Unlock File
                </Button>
              </form>
            )}

            {/* Step D: Ready to Download */}
            {canDownload && (
              <>
                {accessToken && (
                  <div className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Access verified. Short-lived download authorization granted.
                  </div>
                )}

                {displayIntegrityHash && (
                  <div className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <FileCheck2 className="h-4 w-4 text-emerald-600" />
                      SHA-256 File Integrity Fingerprint
                    </div>
                    <p className="mt-1.5 font-mono text-[11px] text-slate-600 break-all">
                      {displayIntegrityHash}
                    </p>
                  </div>
                )}

                {downloadError && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                    {downloadError}
                  </div>
                )}

                <div className="mt-6">
                  <Button
                    size="lg"
                    className="w-full"
                    onClick={handleDownload}
                    loading={downloading}
                  >
                    <Download className="h-4 w-4" />
                    Download File
                  </Button>
                </div>
              </>
            )}
          </Card>
        ) : null}
      </div>

      <div className="text-center text-xs text-slate-400">
        SecureShare · Backend Policy Enforced File Delivery
      </div>
    </div>
  );
}
