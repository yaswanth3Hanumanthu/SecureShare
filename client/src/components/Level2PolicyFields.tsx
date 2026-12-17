import { Eye, EyeOff, KeyRound, UserCheck } from 'lucide-react';
import { useState } from 'react';

export interface Level2PolicyValue {
  password: string;
  requireAuth: boolean;
  allowedEmailsText: string;
}

export function parseAllowedEmails(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

export function Level2PolicyFields({
  value,
  onChange,
}: {
  value: Level2PolicyValue;
  onChange: (next: Level2PolicyValue) => void;
}) {
  const [showPw, setShowPw] = useState(false);

  return (
    <div className="space-y-4 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-4">
      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
        <KeyRound className="h-4 w-4 text-[#1D6BFF]" />
        Level 2 Access Protection Policy
      </div>

      {/* Share Password */}
      <div className="space-y-1.5">
        <label className="block text-xs font-medium text-slate-700">
          Share password {value.requireAuth ? '(optional if recipient auth enabled)' : '(min 4 chars)'}
        </label>
        <div className="relative">
          <input
            type={showPw ? 'text' : 'password'}
            value={value.password}
            onChange={(e) => onChange({ ...value, password: e.target.value })}
            placeholder="Enter a secret access password"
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
        <p className="text-[11px] text-slate-500">
          Hashed with Argon2id on the backend; never stored or logged in plaintext.
        </p>
      </div>

      {/* Recipient Auth Toggle */}
      <label className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-white p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={value.requireAuth}
          onChange={(e) => onChange({ ...value, requireAuth: e.target.checked })}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1D6BFF] focus:ring-blue-500"
        />
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <UserCheck className="h-3.5 w-3.5 text-[#1D6BFF]" />
            Require recipient sign-in
          </div>
          <p className="text-[11px] text-slate-500">
            Recipients must authenticate with a registered SecureShare account before downloading.
          </p>
        </div>
      </label>

      {value.requireAuth && (
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-700">
            Allowed recipient emails (optional)
          </label>
          <textarea
            rows={2}
            value={value.allowedEmailsText}
            onChange={(e) => onChange({ ...value, allowedEmailsText: e.target.value })}
            placeholder="alice@example.com, bob@example.com (leave empty to allow any signed-in user)"
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-3 focus:ring-blue-500/15"
          />
        </div>
      )}
    </div>
  );
}
