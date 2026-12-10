import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Mail,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ActionItem, Decision, FollowUp, Meeting, NavView } from '../types';

interface AiReviewPageProps {
  meeting: Meeting | null;
  onMeetingUpdated: (meeting: Meeting) => void;
  onNavigate: (view: NavView, meetingId?: number) => void;
}

export const AiReviewPage: React.FC<AiReviewPageProps> = ({
  meeting,
  onMeetingUpdated,
  onNavigate,
}) => {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [followUp, setFollowUp] = useState<FollowUp>({
    required: false,
    meeting_title: null,
    date: null,
    time: null,
    unresolved_topics: [],
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!meeting) return;
    setTitle(meeting.title);
    setSummary(meeting.summary);
    setDecisions(meeting.decisions.map((d) => ({ ...d })));
    setActionItems(meeting.action_items.map((a) => ({ ...a })));
    setFollowUp({
      required: Boolean(meeting.follow_up?.required),
      meeting_title: meeting.follow_up?.meeting_title ?? null,
      date: meeting.follow_up?.date ?? null,
      time: meeting.follow_up?.time ?? null,
      unresolved_topics: meeting.follow_up?.unresolved_topics ?? [],
    });
    setError(null);
    setSavedNotice(null);
  }, [meeting]);

  if (!meeting) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <p className="text-base font-semibold text-slate-900">No meeting selected for review</p>
        <p className="mt-1 text-sm text-slate-500">
          Select an analyzed meeting from All Meetings or upload a new transcript.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('meetings')}
          className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Browse Meetings
        </button>
      </div>
    );
  }

  const missingWarnings = [
    ...(meeting.missing_info_warnings || []),
    ...actionItems
      .filter((t) => t.approved !== -1 && (!t.owner || !t.deadline))
      .map(
        (t) =>
          `Task "${t.task}" is missing ${!t.owner && !t.deadline ? 'an owner and deadline' : !t.owner ? 'an owner' : 'a deadline'}.`
      ),
  ];

  const handleAddActionItem = () => {
    setActionItems((prev) => [
      ...prev,
      {
        task: '',
        owner: null,
        deadline: null,
        priority: 'Medium',
        status: 'Pending',
        confidence: 1,
        approved: 1,
      },
    ]);
  };

  const handleSaveReview = async () => {
    setError(null);
    setSavedNotice(null);

    const invalidTask = actionItems.find((a) => a.approved !== -1 && !a.task.trim());
    if (invalidTask) {
      setError('Every kept action item must have a task description.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{ meeting: Meeting }>('/api/ai/review', {
        method: 'POST',
        body: JSON.stringify({
          meeting_id: meeting.id,
          title: title.trim() || meeting.title,
          summary: summary.trim() || meeting.summary,
          decisions: decisions.map((d) => ({
            id: d.id,
            description: d.description,
            rationale: d.rationale,
            approved: d.approved,
          })),
          action_items: actionItems.map((a) => ({
            id: a.id,
            task: a.task.trim(),
            owner: a.owner,
            deadline: a.deadline,
            priority: a.priority,
            status: a.status,
            confidence: a.confidence,
            approved: a.approved,
          })),
          follow_up: followUp,
        }),
      });
      onMeetingUpdated(res.meeting);
      setSavedNotice('Workflow verified and approved. Gmail recaps and Calendar follow-ups are now unlocked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save review.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Human-in-the-Loop Validation</span>
            <span>·</span>
            <span>Model: {meeting.ai_model || 'AI Engine'}</span>
            <span>·</span>
            <span className="tabular-nums">{meeting.meeting_date}</span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-900">{meeting.title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {meeting.reviewed_approved ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('email-recaps', meeting.id)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Mail className="h-4 w-4 text-indigo-600" />
                <span>Draft Gmail Recap</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('calendar', meeting.id)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Calendar className="h-4 w-4 text-indigo-600" />
                <span>Schedule Follow-up</span>
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5" />
              Approval required before email/calendar automation
            </span>
          )}
        </div>
      </div>

      {/* Missing Info Warnings */}
      {missingWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-amber-900">
                Missing or Ambiguous Details Flagged for Review
              </h3>
              <ul className="mt-2 space-y-1 text-xs text-amber-800 list-disc pl-4">
                {Array.from(new Set(missingWarnings)).map((warn, idx) => (
                  <li key={idx}>{warn}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Title & Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h3 className="text-base font-semibold text-slate-900">Meeting Summary</h3>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Meeting Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            AI-Generated Summary (Editable)
          </label>
          <textarea
            rows={4}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className="w-full rounded-lg border border-slate-200 p-3.5 text-sm leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        {meeting.key_topics.length > 0 && (
          <div className="pt-2">
            <span className="text-xs font-medium text-slate-500">Key Topics: </span>
            <span className="text-xs text-slate-700">{meeting.key_topics.join(' · ')}</span>
          </div>
        )}
      </section>

      {/* Extracted Decisions */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Extracted Decisions</h3>
            <p className="text-xs text-slate-500">
              Approve, edit, or reject AI-identified decisions before saving.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setDecisions((prev) => [
                ...prev,
                { description: '', rationale: null, approved: 1 },
              ])
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Decision</span>
          </button>
        </div>

        {decisions.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">
            No formal decisions extracted from this transcript.
          </p>
        ) : (
          <div className="space-y-3">
            {decisions.map((dec, idx) => (
              <div
                key={idx}
                className={`rounded-lg border p-4 transition-colors ${
                  dec.approved === -1
                    ? 'border-red-200 bg-red-50/40 opacity-65'
                    : 'border-slate-200 bg-slate-50/40'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 space-y-2">
                    <input
                      type="text"
                      value={dec.description}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDecisions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, description: val } : item))
                        );
                      }}
                      placeholder="Decision description"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={dec.rationale ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDecisions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, rationale: val || null } : item
                          )
                        );
                      }}
                      placeholder="Rationale (if stated in meeting)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setDecisions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, approved: 1 } : item))
                        )
                      }
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium border ${
                        dec.approved === 1
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                      title="Approve decision"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDecisions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, approved: -1 } : item))
                        )
                      }
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium border ${
                        dec.approved === -1
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-red-50'
                      }`}
                      title="Reject decision"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Action Items Review Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Action Items & Confidence</h3>
            <p className="text-xs text-slate-500">
              Verify or fill missing owners, deadlines, and priority levels.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddActionItem}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Action Item</span>
          </button>
        </div>

        {actionItems.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">
            No action items extracted. Add one manually if needed.
          </p>
        ) : (
          <div className="space-y-3">
            {actionItems.map((item, idx) => {
              const missingOwner = !item.owner?.trim();
              const missingDeadline = !item.deadline?.trim();
              return (
                <div
                  key={idx}
                  className={`rounded-lg border p-4 space-y-3 ${
                    item.approved === -1
                      ? 'border-red-200 bg-red-50/40 opacity-60'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="md:col-span-5">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Task Description
                      </label>
                      <input
                        type="text"
                        value={item.task}
                        onChange={(e) => {
                          const val = e.target.value;
                          setActionItems((prev) =>
                            prev.map((a, i) => (i === idx ? { ...a, task: val } : a))
                          );
                        }}
                        className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Owner {missingOwner && <span className="text-amber-600">(Missing)</span>}
                      </label>
                      <input
                        type="text"
                        value={item.owner ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setActionItems((prev) =>
                            prev.map((a, i) => (i === idx ? { ...a, owner: val || null } : a))
                          );
                        }}
                        placeholder="Assign owner"
                        className={`w-full rounded-lg border px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none ${
                          missingOwner ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                        }`}
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Deadline {missingDeadline && <span className="text-amber-600">(TBD)</span>}
                      </label>
                      <input
                        type="date"
                        value={item.deadline ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setActionItems((prev) =>
                            prev.map((a, i) => (i === idx ? { ...a, deadline: val || null } : a))
                          );
                        }}
                        className={`w-full rounded-lg border px-2.5 py-1.5 text-xs tabular-nums focus:border-indigo-500 focus:outline-none ${
                          missingDeadline ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                        }`}
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Priority
                      </label>
                      <select
                        value={item.priority}
                        onChange={(e) => {
                          const val = e.target.value as 'High' | 'Medium' | 'Low';
                          setActionItems((prev) =>
                            prev.map((a, i) => (i === idx ? { ...a, priority: val } : a))
                          );
                        }}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="High">High</option>
                        <option value="Medium">Medium</option>
                        <option value="Low">Low</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                    <span className="text-slate-500 tabular-nums">
                      AI Confidence: {Math.round((item.confidence ?? 0.8) * 100)}%
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setActionItems((prev) =>
                            prev.map((a, i) =>
                              i === idx ? { ...a, approved: a.approved === -1 ? 1 : -1 } : a
                            )
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                          item.approved === -1
                            ? 'bg-slate-100 text-slate-700'
                            : 'text-red-600 hover:bg-red-50'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{item.approved === -1 ? 'Restore' : 'Reject'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Follow-Up Suggestion Editor */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Follow-up Meeting Details</h3>
            <p className="text-xs text-slate-500">
              Confirm follow-up title, date, and time before scheduling on Google Calendar.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={followUp.required}
              onChange={(e) => setFollowUp((f) => ({ ...f, required: e.target.checked }))}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Follow-up required
          </label>
        </div>

        {followUp.required && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Follow-up Title
              </label>
              <input
                type="text"
                value={followUp.meeting_title ?? ''}
                onChange={(e) =>
                  setFollowUp((f) => ({ ...f, meeting_title: e.target.value || null }))
                }
                placeholder="Progress Review"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
              <input
                type="date"
                value={followUp.date ?? ''}
                onChange={(e) => setFollowUp((f) => ({ ...f, date: e.target.value || null }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Time</label>
              <input
                type="time"
                value={followUp.time ?? ''}
                onChange={(e) => setFollowUp((f) => ({ ...f, time: e.target.value || null }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {followUp.unresolved_topics.length > 0 && (
          <div className="pt-2">
            <p className="text-xs font-medium text-slate-600">Unresolved Topics:</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-600 space-y-0.5">
              {followUp.unresolved_topics.map((topic, idx) => (
                <li key={idx}>{topic}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Confirm & Approve CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Confirm & Approve Extracted Workflow
            </p>
            <p className="text-xs text-slate-600">
              Rejected suggestions are discarded and approved tasks sync directly to Action Items, Gmail Recaps, and Calendar.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveReview}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>{saving ? 'Saving...' : 'Confirm & Approve All'}</span>
        </button>
      </div>
    </div>
  );
};
