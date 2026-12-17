import { type FormEvent, useState } from 'react';
import { ApiError } from '@/api/client';
import { AppShell } from '@/components/AppShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/api/client';

export function SettingsPage() {
  const { user, refreshUser } = useAuth();

  const [name, setName] = useState(user?.name ?? '');
  const [defaultLevel, setDefaultLevel] = useState<1 | 2 | 3 | 4 | 5>(
    user?.defaultSecurityLevel ?? 1,
  );
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setSavingProfile(true);
    try {
      await api.updateProfile({ name, defaultSecurityLevel: defaultLevel });
      await refreshUser();
      setProfileMsg({ type: 'ok', text: 'Profile settings updated.' });
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to update profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setSavingPw(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setPwMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to change password.',
      });
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <AppShell title="User Settings" subtitle="Manage your profile, security defaults, and password">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile & Security Preference</CardTitle>
            <CardDescription>Update your account display name and default level</CardDescription>
          </CardHeader>
          <CardContent>
            {profileMsg && (
              <div
                className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  profileMsg.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {profileMsg.text}
              </div>
            )}

            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <Input
                id="profile-email"
                label="Email"
                value={user?.email ?? ''}
                disabled
                className="bg-slate-50 text-slate-500"
              />
              <Input
                id="profile-name"
                label="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  Default Security Level
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {([1, 2, 3, 4, 5] as const).map((lvl) => {
                    const enabled = lvl <= 5;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        disabled={!enabled}
                        onClick={() => setDefaultLevel(lvl)}
                        className={`rounded-xl border px-2 py-2 text-xs font-semibold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                          defaultLevel === lvl
                            ? 'border-[#1D6BFF] bg-blue-50 text-[#1D6BFF]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        L{lvl}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-400">
                  All 5 security levels are active and enforced by the backend Policy Engine.
                </p>
              </div>

              <Button type="submit" loading={savingProfile}>
                Save Preferences
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between">
            <div>
              <CardTitle>Change Password</CardTitle>
              <CardDescription>Re-hashed using Argon2id on the backend</CardDescription>
            </div>
            <Badge tone="blue">Argon2id</Badge>
          </CardHeader>
          <CardContent>
            {pwMsg && (
              <div
                className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  pwMsg.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {pwMsg.text}
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <Input
                id="current-password"
                type="password"
                label="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <Input
                id="new-password"
                type="password"
                label="New password"
                placeholder="At least 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <Button type="submit" variant="secondary" loading={savingPw}>
                Update Password
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
