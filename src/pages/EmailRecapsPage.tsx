import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mail,
  Send,
  Sparkles,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { apiRequest } from '../lib/api';
import { getGoogleAccessToken } from '../lib/firebase';
import type { EmailRecapLog, Meeting } from '../types';

interface EmailRecapsPageProps {
  meetings: Meeting[];
  initialMeetingId?: number | null;
  googleConnectedEmail: string | null;
  onConnectGoogle: () => Promise<void>;
  onGoogleTokenExpired: () => void;
  onOpenReview: (meeting: Meeting) => void;
}

export const EmailRecapsPage: React.FC<EmailRecapsPageProps> = ({
  meetings,
  initialMeetingId,
  googleConnectedEmail,
  onConnectGoogle,
  onGoogleTokenExpired,
  onOpenReview,
}) => {
  const [selectedMeetingId, setSelectedMeetingId] = useState<number | ''>(
    initialMeetingId || meetings[0]?.id || ''
  );
  const [recipientsInput, setRecipientsInput] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  const [history, setHistory] = useState<EmailRecapLog[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selectedMeeting = meetings.find((m) => m.id === Number(selectedMeetingId)) || null;

  const loadHistory = async () => {
    try {
      const res = await apiRequest<{ history: EmailRecapLog[] }>('/api/email/history');
      setHistory(res.history);
    } catch {
      // Ignore silent history fetch failure
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  useEffect(() => {
    if (initialMeetingId) {
      setSelectedMeetingId(initialMeetingId);
    }
  }, [initialMeetingId]);

  useEffect(() => {
    if (!selectedMeetingId) return;
    const generatePreview = async () => {
      setLoadingPreview(true);
      setError(null);
      try {
        const res = await apiRequest<{
          preview: { subject: string; body: string; reviewed_approved: boolean };
        }>('/api/email/preview', {
          method: 'POST',
          body: JSON.stringify({ meeting_id: Number(selectedMeetingId) }),
        });
        setSubject(res.preview.subject);
        setBody(res.preview.body);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to generate email preview.');
      } finally {
        setLoadingPreview(false);
      }
    };
    generatePreview();
  }, [selectedMeetingId]);

  const parsedRecipients = recipientsInput
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

  const handleRequestSend = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!selectedMeeting) {
      setError('Select a meeting first.');
      return;
    }
    if (!selectedMeeting.reviewed_approved) {
      setError('Complete Human-in-the-Loop AI Review for this meeting before sending recaps.');
      return;
    }
    if (!googleConnectedEmail || !getGoogleAccessToken()) {
      onGoogleTokenExpired();
      setError('Connect your Google Workspace account using "Sign in with Google" to authorize Gmail sending.');
      return;
    }
    if (parsedRecipients.length === 0) {
      setError('Enter at least one recipient email address.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSend = async () => {
    if (!selectedMeeting) return;
    if (!getGoogleAccessToken()) {
      setConfirmOpen(false);
      onGoogleTokenExpired();
      setError('Your Gmail session expired. Please click "Sign in with Google" above and try again.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await apiRequest<{ success: boolean; gmail_message_id?: string }>(
        '/api/email/send',
        {
          method: 'POST',
          includeGoogleToken: true,
          body: JSON.stringify({
            meeting_id: selectedMeeting.id,
            recipients: parsedRecipients,
            subject: subject.trim(),
            body: body.trim(),
          }),
        }
      );
      setConfirmOpen(false);
      setSuccess(
        `Meeting recap sent via Gmail to ${parsedRecipients.join(', ')}${
          res.gmail_message_id ? ` (Message ID: ${res.gmail_message_id})` : ''
        }.`
      );
      await loadHistory();
    } catch (err) {
      setConfirmOpen(false);
      const msg = err instanceof Error ? err.message : 'Failed to send email via Gmail.';
      if (/google workspace|gmail api|token|auth/i.test(msg)) {
        onGoogleTokenExpired();
      }
      setError(msg);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Email Recaps</h2>
          <p className="mt-1 text-sm text-slate-600">
            Preview, customize, and dispatch approved meeting recaps through Gmail.
          </p>
        </div>

        <div className="shrink-0">
          {googleConnectedEmail ? (
            <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>Gmail Connected ({googleConnectedEmail})</span>
            </div>
          ) : (
            <GoogleSignInButton
              disabled={connectingGoogle}
              label={connectingGoogle ? 'Connecting...' : 'Sign in with Google'}
              onClick={async () => {
                setConnectingGoogle(true);
                setError(null);
                try {
                  await onConnectGoogle();
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : 'Could not connect Google Workspace.'
                  );
                } finally {
                  setConnectingGoogle(false);
                }
              }}
            />
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Email Composer */}
      <form
        onSubmit={handleRequestSend}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Select Meeting
            </label>
            <select
              value={selectedMeetingId}
              onChange={(e) => setSelectedMeetingId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">-- Choose a meeting --</option>
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.meeting_date}) {m.reviewed_approved ? '✓ Approved' : '• Pending Review'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Recipients (comma-separated emails) *
            </label>
            <input
              type="text"
              value={recipientsInput}
              onChange={(e) => setRecipientsInput(e.target.value)}
              placeholder="rahul@company.com, priya@company.com"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {selectedMeeting && !selectedMeeting.reviewed_approved && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Human-in-the-Loop protection: You must approve this meeting's AI summary and action items before sending a Gmail recap.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenReview(selectedMeeting)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Review & Approve Now</span>
            </button>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Email Subject
          </label>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            disabled={loadingPreview}
            placeholder="Meeting Recap Subject"
            className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Email Body Preview (Editable)
          </label>
          <textarea
            rows={11}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={loadingPreview}
            className="w-full rounded-lg border border-slate-200 p-3.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {!googleConnectedEmail && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs text-indigo-900">
              Authorize Gmail access for this session to send recap emails directly from your Google account.
            </p>
            <div className="shrink-0">
              <GoogleSignInButton
                disabled={connectingGoogle}
                label={connectingGoogle ? 'Connecting...' : 'Sign in with Google'}
                onClick={async () => {
                  setConnectingGoogle(true);
                  setError(null);
                  try {
                    await onConnectGoogle();
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : 'Could not connect Google Workspace.'
                    );
                  } finally {
                    setConnectingGoogle(false);
                  }
                }}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <span className="text-xs text-slate-500">
            Sent securely through Gmail API after your explicit confirmation.
          </span>
          <button
            type="submit"
            disabled={!selectedMeeting?.reviewed_approved || loadingPreview}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" />
            <span>Preview & Send via Gmail</span>
          </button>
        </div>
      </form>

      {/* Sent Email History */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 mb-4">
          <Mail className="h-4 w-4 text-indigo-600" />
          <h3 className="text-base font-semibold text-slate-900">Sent Recap History</h3>
        </div>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">
            No meeting recap emails dispatched yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {history.map((item) => (
              <div key={item.id} className="py-3.5 flex items-start justify-between gap-4 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 truncate">{item.subject}</p>
                  <p className="mt-0.5 text-xs text-slate-500 truncate">
                    To: {item.recipients.join(', ')} · {item.sent_at}
                  </p>
                </div>
                <span
                  className={`rounded-md px-2 py-0.5 text-xs font-medium shrink-0 ${
                    item.status === 'sent'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-red-50 text-red-700'
                  }`}
                >
                  {item.status === 'sent' ? 'Sent' : 'Failed'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title="Send Meeting Recap via Gmail?"
        description="This will send an email from your connected Google account to the listed recipients."
        details={[
          `Subject: ${subject}`,
          `Recipients (${parsedRecipients.length}): ${parsedRecipients.join(', ')}`,
        ]}
        confirmLabel="Send Email"
        loading={sending}
        onConfirm={handleConfirmSend}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};
