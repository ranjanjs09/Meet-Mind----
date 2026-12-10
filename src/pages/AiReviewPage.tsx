import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  Mail,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  ActionItem,
  Decision,
  FollowUp,
  IssueField,
  Meeting,
  MeetingIssue,
  NavView,
} from '../types';

interface AiReviewPageProps {
  meeting: Meeting | null;
  onMeetingUpdated: (meeting: Meeting) => void;
  onNavigate: (view: NavView, meetingId?: number) => void;
}

const FIELD_LABELS: Record<IssueField, string> = {
  title: 'Meeting Title Conflict',
  meeting_date: 'Meeting Date Conflict',
  participants: 'Participant Name Mismatch',
  follow_up_title: 'Missing Follow-up Title',
  follow_up_date: 'Missing Follow-up Date',
  follow_up_time: 'Missing Follow-up Time',
  action_item: 'Action Item Review',
  other: 'Transcript Discrepancy',
};

export const AiReviewPage: React.FC<AiReviewPageProps> = ({
  meeting,
  onMeetingUpdated,
  onNavigate,
}) => {
  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState('');
  const [participantsInput, setParticipantsInput] = useState('');
  const [summary, setSummary] = useState('');
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [issues, setIssues] = useState<MeetingIssue[]>([]);
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({});
  const [editingIssueId, setEditingIssueId] = useState<string | null>(null);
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
    setMeetingDate(meeting.meeting_date);
    setParticipantsInput(meeting.participants.map((p) => p.name).join(', '));
    setSummary(meeting.summary);
    setDecisions(meeting.decisions.map((d) => ({ ...d })));
    setActionItems(meeting.action_items.map((a) => ({ ...a })));

    const initialIssues = (meeting.issues ?? []).map((issue) => ({ ...issue }));
    setIssues(initialIssues);

    const drafts: Record<string, string> = {};
    for (const issue of initialIssues) {
      drafts[issue.id] =
        issue.resolved_value ?? issue.transcript_value ?? issue.metadata_value ?? '';
    }
    setCustomDrafts(drafts);
    setEditingIssueId(null);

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

  const applyResolvedFieldValue = (field: IssueField, value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (field === 'title') {
      setTitle(trimmed);
    } else if (field === 'meeting_date') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        setMeetingDate(trimmed);
      }
    } else if (field === 'participants') {
      setParticipantsInput(trimmed);
    } else if (field === 'follow_up_title') {
      setFollowUp((prev) => ({ ...prev, required: true, meeting_title: trimmed }));
    } else if (field === 'follow_up_date') {
      setFollowUp((prev) => ({ ...prev, required: true, date: trimmed }));
    } else if (field === 'follow_up_time') {
      setFollowUp((prev) => ({ ...prev, required: true, time: trimmed }));
    }
  };

  const handleSelectIssueResolution = (
    issue: MeetingIssue,
    source: 'metadata' | 'transcript' | 'custom',
    value: string | null
  ) => {
    const cleanVal = (value ?? '').trim();
    if (source === 'custom' && !cleanVal && issue.field !== 'action_item' && issue.field !== 'other') {
      setError(`Enter a valid value for "${FIELD_LABELS[issue.field]}" before approving.`);
      return;
    }
    if (issue.field === 'meeting_date' && cleanVal && !/^\d{4}-\d{2}-\d{2}$/.test(cleanVal)) {
      setError('Meeting date resolution must use YYYY-MM-DD format (e.g., 2026-12-09).');
      return;
    }

    setError(null);
    if (cleanVal) {
      applyResolvedFieldValue(issue.field, cleanVal);
      setCustomDrafts((prev) => ({ ...prev, [issue.id]: cleanVal }));
    }

    setIssues((prev) =>
      prev.map((item) =>
        item.id === issue.id
          ? {
              ...item,
              selected_source: source,
              resolved_value: cleanVal || item.resolved_value,
              approval_status: 'approved',
            }
          : item
      )
    );
    if (editingIssueId === issue.id) {
      setEditingIssueId(null);
    }
  };

  const handleSetIssueStatus = (issueId: string, status: 'pending' | 'approved' | 'rejected') => {
    setError(null);
    setIssues((prev) =>
      prev.map((item) =>
        item.id === issueId
          ? {
              ...item,
              approval_status: status,
            }
          : item
      )
    );
  };

  const pendingIssuesCount = issues.filter((i) => i.approval_status === 'pending').length;
  const approvedIssuesCount = issues.filter((i) => i.approval_status === 'approved').length;
  const rejectedIssuesCount = issues.filter((i) => i.approval_status === 'rejected').length;

  const legacyWarnings =
    issues.length === 0
      ? [
          ...(meeting.missing_info_warnings || []),
          ...actionItems
            .filter((t) => t.approved !== -1 && (!t.owner || !t.deadline))
            .map(
              (t) =>
                `Task "${t.task}" is missing ${!t.owner && !t.deadline ? 'an owner and deadline' : !t.owner ? 'an owner' : 'a deadline'}.`
            ),
        ]
      : [];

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

    if (pendingIssuesCount > 0) {
      setError(
        `Please resolve and approve or dismiss all ${pendingIssuesCount} pending conflict/missing-information issue(s) above before finalizing approval.`
      );
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(meetingDate.trim())) {
      setError('Meeting date must be in YYYY-MM-DD format.');
      return;
    }

    const invalidTask = actionItems.find((a) => a.approved !== -1 && !a.task.trim());
    if (invalidTask) {
      setError('Every kept action item must have a task description.');
      return;
    }

    const parsedParticipants = participantsInput
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const res = await apiRequest<{ meeting: Meeting }>('/api/ai/review', {
        method: 'POST',
        body: JSON.stringify({
          meeting_id: meeting.id,
          title: title.trim() || meeting.title,
          meeting_date: meetingDate.trim(),
          participants: parsedParticipants,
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
          issues,
        }),
      });
      onMeetingUpdated(res.meeting);
      setSavedNotice(
        'Conflicts resolved and final meeting record updated. Gmail recaps and Calendar follow-ups are now unlocked.'
      );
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
            <span className="tabular-nums">{meetingDate || meeting.meeting_date}</span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-900">{title || meeting.title}</h2>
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

      {/* Conflict & Missing Information Reconciliation */}
      {issues.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-white overflow-hidden">
          <div className="border-b border-amber-100 bg-amber-50/70 px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Metadata Conflicts & Missing Information ({issues.length})
                </h3>
                <p className="text-xs text-slate-600">
                  Original metadata was preserved. Compare both values, choose or manually edit each resolution, and approve before updating the final record.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-medium shrink-0">
              <span className="rounded-md bg-amber-100 px-2.5 py-1 text-amber-800 tabular-nums">
                {pendingIssuesCount} Pending
              </span>
              <span className="rounded-md bg-emerald-100 px-2.5 py-1 text-emerald-800 tabular-nums">
                {approvedIssuesCount} Approved
              </span>
              {rejectedIssuesCount > 0 && (
                <span className="rounded-md bg-slate-100 px-2.5 py-1 text-slate-700 tabular-nums">
                  {rejectedIssuesCount} Dismissed
                </span>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {issues.map((issue) => {
              const isEditing = editingIssueId === issue.id;
              const draftVal = customDrafts[issue.id] ?? '';
              const statusColors =
                issue.approval_status === 'approved'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : issue.approval_status === 'rejected'
                    ? 'bg-slate-100 text-slate-600 border-slate-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200';

              return (
                <div key={issue.id} className="p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div>
                      <span className="inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {FIELD_LABELS[issue.field]}
                      </span>
                      <p className="mt-1.5 text-sm font-semibold text-slate-900">
                        {issue.issue_description}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold capitalize shrink-0 ${statusColors}`}
                    >
                      {issue.approval_status === 'approved' && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {issue.approval_status === 'pending' && <AlertTriangle className="h-3.5 w-3.5" />}
                      {issue.approval_status === 'rejected' && <X className="h-3.5 w-3.5" />}
                      <span>Status: {issue.approval_status}</span>
                    </span>
                  </div>

                  {/* Side-by-Side Metadata vs Transcript Comparison */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div
                      className={`rounded-lg border p-3.5 ${
                        issue.selected_source === 'metadata' && issue.approval_status === 'approved'
                          ? 'border-emerald-400 bg-emerald-50/40'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Metadata Value
                        </span>
                        {issue.metadata_value && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectIssueResolution(issue, 'metadata', issue.metadata_value)
                            }
                            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                              issue.selected_source === 'metadata' &&
                              issue.approval_status === 'approved'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700'
                            }`}
                          >
                            {issue.selected_source === 'metadata' &&
                            issue.approval_status === 'approved'
                              ? 'Selected & Approved'
                              : 'Select Metadata'}
                          </button>
                        )}
                      </div>
                      <p className="text-sm text-slate-900 break-words">
                        {issue.metadata_value ? (
                          issue.metadata_value
                        ) : (
                          <span className="italic text-slate-400">Not provided in metadata</span>
                        )}
                      </p>
                    </div>

                    <div
                      className={`rounded-lg border p-3.5 ${
                        issue.selected_source === 'transcript' && issue.approval_status === 'approved'
                          ? 'border-emerald-400 bg-emerald-50/40'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Transcript Value
                        </span>
                        {issue.transcript_value && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectIssueResolution(issue, 'transcript', issue.transcript_value)
                            }
                            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                              issue.selected_source === 'transcript' &&
                              issue.approval_status === 'approved'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700'
                            }`}
                          >
                            {issue.selected_source === 'transcript' &&
                            issue.approval_status === 'approved'
                              ? 'Selected & Approved'
                              : 'Select Transcript'}
                          </button>
                        )}
                      </div>
                      <p className="text-sm text-slate-900 break-words">
                        {issue.transcript_value ? (
                          issue.transcript_value
                        ) : (
                          <span className="italic text-slate-400">Not stated in transcript</span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Recommended Resolution + Manual Edit Controls */}
                  <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 text-xs text-indigo-950">
                    <span className="font-semibold text-indigo-900">Recommended Resolution: </span>
                    <span>{issue.recommended_resolution}</span>
                    {issue.approval_status === 'approved' && issue.resolved_value && (
                      <div className="mt-1 text-emerald-800 font-medium">
                        Final Resolved Value: "{issue.resolved_value}" ({issue.selected_source})
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                      <input
                        type={
                          issue.field === 'meeting_date' || issue.field === 'follow_up_date'
                            ? 'date'
                            : issue.field === 'follow_up_time'
                              ? 'time'
                              : 'text'
                        }
                        value={draftVal}
                        onChange={(e) =>
                          setCustomDrafts((prev) => ({ ...prev, [issue.id]: e.target.value }))
                        }
                        placeholder="Enter resolved value manually..."
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSelectIssueResolution(issue, 'custom', draftVal)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Apply & Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingIssueId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingIssueId(issue.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-indigo-600" />
                        <span>Edit Value Manually</span>
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectIssueResolution(
                              issue,
                              issue.selected_source ?? 'custom',
                              issue.resolved_value ||
                                draftVal ||
                                issue.transcript_value ||
                                issue.metadata_value ||
                                'Verified manually'
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium border ${
                            issue.approval_status === 'approved'
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300 hover:text-emerald-700'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetIssueStatus(issue.id, 'rejected')}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium border ${
                            issue.approval_status === 'rejected'
                              ? 'bg-slate-700 border-slate-700 text-white'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Legacy Missing Info Warnings */}
      {legacyWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-amber-900">
                Missing or Ambiguous Details Flagged for Review
              </h3>
              <ul className="mt-2 space-y-1 text-xs text-amber-800 list-disc pl-4">
                {Array.from(new Set(legacyWarnings)).map((warn, idx) => (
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

      {/* Title, Date, Participants & Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h3 className="text-base font-semibold text-slate-900">Final Meeting Record & Summary</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Meeting Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Meeting Date</label>
            <input
              type="date"
              value={meetingDate}
              onChange={(e) => setMeetingDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Verified Participants (comma-separated)
          </label>
          <input
            type="text"
            value={participantsInput}
            onChange={(e) => setParticipantsInput(e.target.value)}
            placeholder="e.g., Rahul, Priya, Ananya"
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
                Follow-up Title {!followUp.meeting_title && <span className="text-amber-600">(Missing)</span>}
              </label>
              <input
                type="text"
                value={followUp.meeting_title ?? ''}
                onChange={(e) =>
                  setFollowUp((f) => ({ ...f, meeting_title: e.target.value || null }))
                }
                placeholder="Progress Review"
                className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none ${
                  !followUp.meeting_title ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Date {!followUp.date && <span className="text-amber-600">(Missing)</span>}
              </label>
              <input
                type="date"
                value={followUp.date ?? ''}
                onChange={(e) => setFollowUp((f) => ({ ...f, date: e.target.value || null }))}
                className={`w-full rounded-lg border px-3 py-2 text-sm tabular-nums focus:border-indigo-500 focus:outline-none ${
                  !followUp.date ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Time {!followUp.time && <span className="text-amber-600">(Missing)</span>}
              </label>
              <input
                type="time"
                value={followUp.time ?? ''}
                onChange={(e) => setFollowUp((f) => ({ ...f, time: e.target.value || null }))}
                className={`w-full rounded-lg border px-3 py-2 text-sm tabular-nums focus:border-indigo-500 focus:outline-none ${
                  !followUp.time ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                }`}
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
              Confirm & Approve Final Meeting Record
            </p>
            <p className="text-xs text-slate-600">
              {pendingIssuesCount > 0
                ? `${pendingIssuesCount} conflict/missing-info issue(s) still require your approval or dismissal above before finalizing.`
                : 'Rejected suggestions are discarded and approved details update the final record, unlocking Gmail Recaps and Calendar.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving || pendingIssuesCount > 0}
          onClick={handleSaveReview}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>{saving ? 'Saving...' : 'Confirm & Approve All'}</span>
        </button>
      </div>
    </div>
  );
};
