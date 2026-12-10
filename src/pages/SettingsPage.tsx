import React, { useState } from 'react';
import { CheckCircle2, LogOut, Shield, User as UserIcon } from 'lucide-react';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { apiRequest } from '../lib/api';
import type { AiEngineStatus, User } from '../types';

interface SettingsPageProps {
  user: User;
  googleConnectedEmail: string | null;
  aiEngines: AiEngineStatus;
  onUserUpdated: (user: User) => void;
  onConnectGoogle: (forceConsent?: boolean) => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  onLogout: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  googleConnectedEmail,
  aiEngines,
  onUserUpdated,
  onConnectGoogle,
  onDisconnectGoogle,
  onLogout,
}) => {
  const [name, setName] = useState(user.name);
  const [savingProfile, setSavingProfile] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name: name.trim() }),
      });
      onUserUpdated(res.user);
      setMessage('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Settings & Profile</h2>
        <p className="mt-1 text-sm text-slate-600">
          Manage your account details and Google Workspace connections for Gmail and Calendar.
        </p>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* User Profile */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
          <UserIcon className="h-4 w-4 text-indigo-600" />
          <h3 className="text-base font-semibold text-slate-900">User Profile</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Account Email</label>
            <input
              type="email"
              disabled
              value={user.email}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-slate-500">
            Authentication method: {user.auth_provider === 'google' ? 'Google Account' : 'Email & Password'}
          </span>
          <button
            type="submit"
            disabled={savingProfile}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>

      {/* Google Workspace Integration */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
          <Shield className="h-4 w-4 text-indigo-600" />
          <h3 className="text-base font-semibold text-slate-900">Google Workspace Integration</h3>
        </div>

        <p className="text-sm text-slate-600">
          Connect your Google account to send approved meeting recaps via Gmail and schedule follow-up events on Google Calendar.
        </p>

        {googleConnectedEmail ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center gap-2.5 text-sm text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <p className="font-semibold">Connected as {googleConnectedEmail}</p>
                <p className="text-xs text-emerald-700">
                  Gmail send and Google Calendar event permissions active for this session.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={googleBusy}
              onClick={async () => {
                setGoogleBusy(true);
                try {
                  await onDisconnectGoogle();
                  setMessage('Google Workspace disconnected.');
                } finally {
                  setGoogleBusy(false);
                }
              }}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
            >
              Disconnect
            </button>
          </div>
        ) : (
          <div>
            <GoogleSignInButton
              disabled={googleBusy}
              label={googleBusy ? 'Connecting...' : 'Sign in with Google'}
              onClick={async () => {
                setGoogleBusy(true);
                setError(null);
                try {
                  await onConnectGoogle();
                  setMessage('Google Workspace connected successfully.');
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : 'Google Workspace connection cancelled.'
                  );
                } finally {
                  setGoogleBusy(false);
                }
              }}
            />
          </div>
        )}
      </section>

      {/* AI Engine Availability (Read-Only) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
        <h3 className="text-base font-semibold text-slate-900">AI Intelligence Engines</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg border border-slate-200 p-3.5 flex items-center justify-between">
            <span className="font-medium text-slate-800">Gemini 4 Hydrogen</span>
            <span
              className={`text-xs font-medium ${
                aiEngines.gemini_configured ? 'text-emerald-700' : 'text-slate-400'
              }`}
            >
              {aiEngines.gemini_configured ? 'Available' : 'Not Configured'}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200 p-3.5 flex items-center justify-between">
            <span className="font-medium text-slate-800">Groq Cloud AI</span>
            <span
              className={`text-xs font-medium ${
                aiEngines.groq_configured ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {aiEngines.groq_configured ? 'Available' : 'Optional Secret'}
            </span>
          </div>
        </div>
      </section>

      {/* Session Logout */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 transition-colors"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out of MeetMind</span>
        </button>
      </div>
    </div>
  );
};
