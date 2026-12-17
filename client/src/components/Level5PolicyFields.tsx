import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { parseAllowedEmails } from '@/components/Level2PolicyFields';
import {
  buildLevel4ShareOptions,
  type ExpiryPreset,
  Level4PolicyFields,
  type Level4PolicyValue,
} from '@/components/Level4PolicyFields';

export interface Level5PolicyValue {
  password: string;
  allowedEmailsText: string;
  timeLimits: Level4PolicyValue;
}

export const defaultLevel5Policy = (): Level5PolicyValue => ({
  password: '',
  allowedEmailsText: '',
  timeLimits: {
    expiryPreset: '60',
    customExpiresAt: '',
    oneTimeDownload: true,
    maxDownloadsText: '1',
  },
});

function getPasswordStrength(pw: string): { label: string; score: number; color: string } {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score += 1;

  if (score <= 1) return { label: 'Weak (min 8 chars)', score: 1, color: 'bg-red-500' };
  if (score === 2) return { label: 'Fair', score: 2, color: 'bg-amber-500' };
  if (score === 3) return { label: 'Good', score: 3, color: 'bg-blue-500' };
  return { label: 'Strong', score: 4, color: 'bg-emerald-500' };
}

export function buildLevel5ShareOptions(value: Level5PolicyValue):
  | {
      ok: true;
      data: {
        password: string;
        recipientRestrictions: { requireAuth: true; allowedEmails: string[] };
        expiresAt?: string;
        expiresInMinutes?: number;
        maxDownloads?: number;
        oneTimeDownload?: boolean;
      };
    }
  | { ok: false; error: string } {
  const password = value.password.trim();
  if (password.length < 8) {
    return {
      ok: false,
      error: 'Level 5 requires a strong share password of at least 8 characters.',
    };
  }

  if (value.timeLimits.expiryPreset === 'none') {
    return {
      ok: false,
      error: 'Level 5 requires an automatic expiration window.',
    };
  }

  if (!value.timeLimits.oneTimeDownload && !value.timeLimits.maxDownloadsText.trim()) {
    return {
      ok: false,
      error: 'Level 5 requires a maximum download limit or one-time download.',
    };
  }

  const timeParsed = buildLevel4ShareOptions(value.timeLimits);
  if (!timeParsed.ok) {
    return timeParsed;
  }

  return {
    ok: true,
    data: {
      password,
      recipientRestrictions: {
        requireAuth: true,
        allowedEmails: parseAllowedEmails(value.allowedEmailsText),
      },
      ...timeParsed.data,
    },
  };
}

export function Level5PolicyFields({
  value,
  onChange,
}: {
  value: Level5PolicyValue;
  onChange: (next: Level5PolicyValue) => void;
}) {
  const [showPw, setShowPw] = useState(false);
  const strength = getPasswordStrength(value.password);

  // Filter out 'none' expiry for Level 5 while reusing Level4PolicyFields cleanly
  const handleTimeChange = (nextTime: Level4PolicyValue) => {
    const safePreset: ExpiryPreset =
      nextTime.expiryPreset === 'none' ? '60' : nextTime.expiryPreset;
    onChange({
      ...value,
      timeLimits: { ...nextTime, expiryPreset: safePreset },
    });
  };

  return (
    <div className="space-y-4">
      {/* Unified Maximum Security Summary */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-white">
        <div className="flex items-center gap-2 text-xs font-bold">
          <ShieldCheck className="h-4 w-4 text-blue-400" />
          Level 5 · Maximum Multi-Layer Protection
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px] text-slate-300">
          <span className="flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-emerald-400" />
            AES-256-GCM + SHA-256
          </span>
          <span className="flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
            Argon2id + Brute-Force Lock
          </span>
          <span className="flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
            Recipient Auth Enforced
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Atomic Limits + Full Audit
          </span>
        </div>
      </div>

      {/* Strong Password & Recipient Allowlist */}
      <div className="space-y-4 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-700">
              Mandatory Strong Share Password (min 8 chars)
            </label>
            {value.password && (
              <span className="text-[11px] font-semibold text-slate-600">{strength.label}</span>
            )}
          </div>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              value={value.password}
              onChange={(e) => onChange({ ...value, password: e.target.value })}
              placeholder="Enter a strong password (8+ characters)"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-3 focus:ring-blue-500/15"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label={showPw ? 'Hide password' : 'Show password'}
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {value.password && (
            <div className="grid grid-cols-4 gap-1 pt-1">
              {[1, 2, 3, 4].map((step) => (
                <div
                  key={step}
                  className={`h-1 rounded-full ${
                    strength.score >= step ? strength.color : 'bg-slate-200'
                  }`}
                />
              ))}
            </div>
          )}
          <p className="text-[11px] text-slate-500">
            Auto-locks for 15 minutes after 5 consecutive wrong verification attempts.
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-700">
              Allowed Recipient Emails (Recipient Auth Required)
            </label>
            <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white">
              Auth Locked ON
            </span>
          </div>
          <textarea
            rows={2}
            value={value.allowedEmailsText}
            onChange={(e) => onChange({ ...value, allowedEmailsText: e.target.value })}
            placeholder="alice@example.com, bob@example.com (leave empty to require any registered SecureShare account)"
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-3 focus:ring-blue-500/15"
          />
        </div>
      </div>

      {/* Time & Download Limits */}
      <Level4PolicyFields value={value.timeLimits} onChange={handleTimeChange} />
    </div>
  );
}
