import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ExternalLink,
  Plus,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { apiRequest } from '../lib/api';
import { getGoogleAccessToken } from '../lib/firebase';
import type { GoogleCalendarEvent, LocalCalendarEvent, Meeting } from '../types';

interface CalendarPageProps {
  meetings: Meeting[];
  initialMeetingId?: number | null;
  googleConnectedEmail: string | null;
  hasCalendarPermission?: boolean;
  onConnectGoogle: (forceConsent?: boolean) => Promise<void>;
  onGoogleTokenExpired: () => void;
  onOpenReview: (meeting: Meeting) => void;
  onRefreshDashboard: () => Promise<void>;
}

export const CalendarPage: React.FC<CalendarPageProps> = ({
  meetings,
  initialMeetingId,
  googleConnectedEmail,
  hasCalendarPermission = true,
  onConnectGoogle,
  onGoogleTokenExpired,
  onOpenReview,
  onRefreshDashboard,
}) => {
  const [selectedMeetingId, setSelectedMeetingId] = useState<number | ''>(initialMeetingId || '');
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [description, setDescription] = useState('');
  const [attendeesInput, setAttendeesInput] = useState('');
  const [syncToGoogle, setSyncToGoogle] = useState(true);

  const [localEvents, setLocalEvents] = useState<LocalCalendarEvent[]>([]);
  const [googleEvents, setGoogleEvents] = useState<GoogleCalendarEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<LocalCalendarEvent | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selectedMeeting = meetings.find((m) => m.id === Number(selectedMeetingId)) || null;

  const loadEvents = async () => {
    setLoadingEvents(true);
    try {
      const res = await apiRequest<{
        events: LocalCalendarEvent[];
        google_events: GoogleCalendarEvent[];
        google_sync_error: string | null;
      }>('/api/calendar/events', { includeGoogleToken: true });
      setLocalEvents(res.events);
      setGoogleEvents(res.google_events || []);
    } catch {
      // Ignore silent load errors
    } finally {
      setLoadingEvents(false);
    }
  };

  useEffect(() => {
    loadEvents();
  }, [googleConnectedEmail]);

  useEffect(() => {
    if (initialMeetingId) {
      setSelectedMeetingId(initialMeetingId);
    }
  }, [initialMeetingId]);

  useEffect(() => {
    if (!selectedMeeting) return;
    setTitle(
      selectedMeeting.follow_up?.meeting_title || `Follow-up: ${selectedMeeting.title}`
    );
    if (selectedMeeting.follow_up?.date) {
      setEventDate(selectedMeeting.follow_up.date);
    }
    if (selectedMeeting.follow_up?.time) {
      setEventTime(selectedMeeting.follow_up.time);
    }
    const unresolved = selectedMeeting.follow_up?.unresolved_topics?.length
      ? `\n\nUnresolved Topics:\n- ${selectedMeeting.follow_up.unresolved_topics.join('\n- ')}`
      : '';
    setDescription(`Follow-up for "${selectedMeeting.title}".\n\nSummary:\n${selectedMeeting.summary}${unresolved}`);
  }, [selectedMeetingId]);

  const parsedAttendees = attendeesInput
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);

  const handleRequestCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (selectedMeeting && !selectedMeeting.reviewed_approved) {
      setError('Please approve the AI Review for this meeting before scheduling its follow-up.');
      return;
    }
    if (!title.trim() || !eventDate || !eventTime) {
      setError('Event title, clear date, and start time are required before creating a follow-up.');
      return;
    }
    if (syncToGoogle && (!googleConnectedEmail || !getGoogleAccessToken())) {
      onGoogleTokenExpired();
      setError('Please sign in with Google to sync this event to Google Calendar, or uncheck Google sync.');
      return;
    }
    setConfirmCreateOpen(true);
  };

  const handleConfirmCreate = async () => {
    if (syncToGoogle && !getGoogleAccessToken()) {
      setConfirmCreateOpen(false);
      onGoogleTokenExpired();
      setError('Your Google Calendar session expired. Please click "Sign in with Google" above and try again.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      await apiRequest('/api/calendar/events', {
        method: 'POST',
        includeGoogleToken: syncToGoogle,
        body: JSON.stringify({
          meeting_id: selectedMeeting ? selectedMeeting.id : null,
          title: title.trim(),
          event_date: eventDate,
          event_time: eventTime,
          duration_minutes: durationMinutes,
          description: description.trim(),
          attendees: parsedAttendees,
          sync_to_google: syncToGoogle,
        }),
      });
      setConfirmCreateOpen(false);
      setSuccess(
        syncToGoogle
          ? `Follow-up event "${title}" created on Google Calendar.`
          : `Follow-up event "${title}" saved to your MeetMind schedule.`
      );
      setTitle('');
      setEventDate('');
      setEventTime('');
      setDescription('');
      setAttendeesInput('');
      setSelectedMeetingId('');
      await Promise.all([loadEvents(), onRefreshDashboard()]);
    } catch (err) {
      setConfirmCreateOpen(false);
      const msg = err instanceof Error ? err.message : 'Failed to create calendar event.';
      if (/google workspace|calendar api|token|auth/i.test(msg)) {
        onGoogleTokenExpired();
      }
      setError(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDeleteLocal = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/calendar/events/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await Promise.all([loadEvents(), onRefreshDashboard()]);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Calendar & Follow-ups</h2>
          <p className="mt-1 text-sm text-slate-600">
            Review follow-up suggestions, schedule events onto Google Calendar, and track upcoming meetings.
          </p>
        </div>

        <div className="shrink-0">
          {googleConnectedEmail && hasCalendarPermission ? (
            <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>Calendar Connected ({googleConnectedEmail})</span>
            </div>
          ) : googleConnectedEmail && !hasCalendarPermission ? (
            <button
              type="button"
              disabled={connectingGoogle}
              onClick={async () => {
                setConnectingGoogle(true);
                setError(null);
                try {
                  await onConnectGoogle(true);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not connect Google Calendar.');
                } finally {
                  setConnectingGoogle(false);
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
            >
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>
                {connectingGoogle ? 'Connecting...' : 'Grant Calendar Permission'}
              </span>
            </button>
          ) : (
            <GoogleSignInButton
              disabled={connectingGoogle}
              label={connectingGoogle ? 'Connecting...' : 'Sign in with Google'}
              onClick={async () => {
                setConnectingGoogle(true);
                setError(null);
                try {
                  await onConnectGoogle(true);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not connect Google Calendar.');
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

      {/* Schedule Follow-up Form */}
      <form
        onSubmit={handleRequestCreate}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-base font-semibold text-slate-900">Create Follow-up Event</h3>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={syncToGoogle}
              onChange={(e) => setSyncToGoogle(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Sync to Google Calendar
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Source Meeting (Optional)
            </label>
            <select
              value={selectedMeetingId}
              onChange={(e) => setSelectedMeetingId(e.target.value ? Number(e.target.value) : '')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">-- Standalone follow-up event --</option>
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.meeting_date}) {m.reviewed_approved ? '✓ Approved' : '• Pending Review'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Event Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Project Progress Review"
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {selectedMeeting && !selectedMeeting.reviewed_approved && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Please complete Human-in-the-Loop AI Review for "{selectedMeeting.title}" before creating its follow-up event.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenReview(selectedMeeting)}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 shrink-0"
            >
              Open AI Review
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Date *</label>
            <input
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Start Time *</label>
            <input
              type="time"
              required
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Duration (minutes)
            </label>
            <select
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums focus:border-indigo-500 focus:outline-none"
            >
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
              <option value={60}>60 minutes</option>
              <option value={90}>90 minutes</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Attendees (comma-separated emails, optional)
          </label>
          <input
            type="text"
            value={attendeesInput}
            onChange={(e) => setAttendeesInput(e.target.value)}
            placeholder="rahul@company.com, priya@company.com"
            className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Event Agenda / Description
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Agenda items and unresolved topics to cover"
            className="w-full rounded-lg border border-slate-200 p-3.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Review & Create Event</span>
          </button>
        </div>
      </form>

      {/* Upcoming Events Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2 mb-4">
            <CalendarIcon className="h-4 w-4 text-indigo-600" />
            <h3 className="text-base font-semibold text-slate-900">
              MeetMind Scheduled Follow-ups
            </h3>
          </div>
          {localEvents.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No follow-up events scheduled yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {localEvents.map((ev) => (
                <div key={ev.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{ev.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {ev.event_date} at {ev.event_time} ({ev.duration_minutes} min)
                    </p>
                    {ev.google_event_id && (
                      <span className="mt-1 inline-block text-xs font-medium text-emerald-700">
                        Synced to Google Calendar
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(ev)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 shrink-0"
                    title="Remove scheduled record"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Google Calendar Upcoming</h3>
            {loadingEvents && <span className="text-xs text-slate-400">Syncing...</span>}
          </div>
          {!googleConnectedEmail ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Sign in with Google above to view your live Google Calendar events.
            </p>
          ) : googleEvents.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No upcoming events found on your primary Google Calendar.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {googleEvents.map((gEv) => {
                const startVal = gEv.start?.dateTime || gEv.start?.date || '';
                const formatted = startVal ? new Date(startVal).toLocaleString() : 'TBD';
                return (
                  <div key={gEv.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {gEv.summary || '(Untitled Event)'}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{formatted}</p>
                    </div>
                    {gEv.htmlLink && (
                      <a
                        href={gEv.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 shrink-0"
                        title="Open in Google Calendar"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirmCreateOpen}
        title={syncToGoogle ? 'Create Event on Google Calendar?' : 'Save Follow-up Event?'}
        description={
          syncToGoogle
            ? 'This will add the event to your connected Google Calendar and notify any listed attendees.'
            : 'This will save the follow-up meeting to your MeetMind workspace schedule.'
        }
        details={[
          `Title: ${title}`,
          `When: ${eventDate} at ${eventTime} (${durationMinutes} min)`,
          ...(parsedAttendees.length > 0 ? [`Attendees: ${parsedAttendees.join(', ')}`] : []),
        ]}
        confirmLabel="Create Event"
        loading={creating}
        onConfirm={handleConfirmCreate}
        onCancel={() => setConfirmCreateOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Scheduled Record"
        description={`Remove "${deleteTarget?.title}" from MeetMind's follow-up schedule?`}
        confirmLabel="Remove"
        variant="danger"
        loading={deleting}
        onConfirm={handleConfirmDeleteLocal}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
