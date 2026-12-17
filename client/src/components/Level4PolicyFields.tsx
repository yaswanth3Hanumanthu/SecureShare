import { Clock, Download, Flame } from 'lucide-react';

export type ExpiryPreset = 'none' | '15' | '60' | '1440' | '10080' | 'custom';

export interface Level4PolicyValue {
  expiryPreset: ExpiryPreset;
  customExpiresAt: string;
  oneTimeDownload: boolean;
  maxDownloadsText: string;
}

export const defaultLevel4Policy = (): Level4PolicyValue => ({
  expiryPreset: '60',
  customExpiresAt: '',
  oneTimeDownload: false,
  maxDownloadsText: '',
});

export function buildLevel4ShareOptions(value: Level4PolicyValue):
  | {
      ok: true;
      data: {
        expiresAt?: string;
        expiresInMinutes?: number;
        maxDownloads?: number;
        oneTimeDownload?: boolean;
      };
    }
  | { ok: false; error: string } {
  let expiresAt: string | undefined;
  let expiresInMinutes: number | undefined;

  if (value.expiryPreset === 'custom') {
    if (!value.customExpiresAt) {
      return { ok: false, error: 'Please select a custom expiration date and time.' };
    }
    const parsed = new Date(value.customExpiresAt);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      return { ok: false, error: 'Custom expiration time must be in the future.' };
    }
    expiresAt = parsed.toISOString();
  } else if (value.expiryPreset !== 'none') {
    expiresInMinutes = Number(value.expiryPreset);
  }

  let oneTimeDownload: boolean | undefined;
  let maxDownloads: number | undefined;

  if (value.oneTimeDownload) {
    oneTimeDownload = true;
    maxDownloads = 1;
  } else if (value.maxDownloadsText.trim()) {
    const parsedMax = Number(value.maxDownloadsText.trim());
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 10000) {
      return {
        ok: false,
        error: 'Maximum download count must be a whole number between 1 and 10,000.',
      };
    }
    maxDownloads = parsedMax;
  }

  if (!expiresAt && !expiresInMinutes && !maxDownloads) {
    return {
      ok: false,
      error: 'Level 4 requires an expiration time, a download limit (or one-time option), or both.',
    };
  }

  return {
    ok: true,
    data: {
      ...(expiresAt ? { expiresAt } : {}),
      ...(expiresInMinutes ? { expiresInMinutes } : {}),
      ...(maxDownloads ? { maxDownloads } : {}),
      ...(oneTimeDownload ? { oneTimeDownload } : {}),
    },
  };
}

const presets: { value: ExpiryPreset; label: string }[] = [
  { value: '15', label: '15 min' },
  { value: '60', label: '1 hour' },
  { value: '1440', label: '24 hours' },
  { value: '10080', label: '7 days' },
  { value: 'custom', label: 'Custom' },
  { value: 'none', label: 'No expiry' },
];

export function Level4PolicyFields({
  value,
  onChange,
}: {
  value: Level4PolicyValue;
  onChange: (next: Level4PolicyValue) => void;
}) {
  return (
    <div className="space-y-4 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4">
      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
        <Clock className="h-4 w-4 text-amber-600" />
        Level 4 Time &amp; Download Controls
      </div>

      {/* Expiration Presets */}
      <div className="space-y-2">
        <label className="block text-xs font-medium text-slate-700">
          Automatic Expiration Window
        </label>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
          {presets.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => onChange({ ...value, expiryPreset: preset.value })}
              className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                value.expiryPreset === preset.value
                  ? 'border-[#1D6BFF] bg-blue-50 text-[#1D6BFF]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {value.expiryPreset === 'custom' && (
          <input
            type="datetime-local"
            value={value.customExpiresAt}
            onChange={(e) => onChange({ ...value, customExpiresAt: e.target.value })}
            className="mt-2 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-3 focus:ring-blue-500/15"
          />
        )}
      </div>

      {/* One-Time Download Toggle */}
      <label className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-white p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={value.oneTimeDownload}
          onChange={(e) =>
            onChange({
              ...value,
              oneTimeDownload: e.target.checked,
              maxDownloadsText: e.target.checked ? '1' : '',
            })
          }
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1D6BFF] focus:ring-blue-500"
        />
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <Flame className="h-3.5 w-3.5 text-amber-600" />
            One-time download (burn after 1st download)
          </div>
          <p className="text-[11px] text-slate-500">
            Atomically locks the link after a single successful download—even under simultaneous
            requests.
          </p>
        </div>
      </label>

      {/* Custom Max Downloads */}
      {!value.oneTimeDownload && (
        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
            <Download className="h-3.5 w-3.5 text-slate-500" />
            Maximum download count (optional)
          </label>
          <input
            type="number"
            min={1}
            max={10000}
            value={value.maxDownloadsText}
            onChange={(e) => onChange({ ...value, maxDownloadsText: e.target.value })}
            placeholder="Leave empty for unlimited within expiry window"
            className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-3 focus:ring-blue-500/15"
          />
        </div>
      )}
    </div>
  );
}
