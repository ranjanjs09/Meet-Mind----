import React, { useState } from 'react';
import {
  Calendar,
  Eye,
  Mail,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { apiRequest } from '../lib/api';
import type { Meeting, NavView } from '../types';

interface MeetingsPageProps {
  meetings: Meeting[];
  selectedMeeting: Meeting | null;
  onSelectMeeting: (meeting: Meeting | null) => void;
  onOpenReview: (meeting: Meeting) => void;
  onNavigate: (view: NavView, meetingId?: number) => void;
  onDeleted: (meetingId: number) => void;
}

export const MeetingsPage: React.FC<MeetingsPageProps> = ({
  meetings,
  selectedMeeting,
  onSelectMeeting,
  onOpenReview,
  onNavigate,
  onDeleted,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'needs_review'>('all');
  const [deleteTarget, setDeleteTarget] = useState<Meeting | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  const filtered = meetings.filter((m) => {
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = `${m.title} ${m.summary} ${m.participants.map((p) => p.name).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (statusFilter === 'approved' && !m.reviewed_approved) return false;
    if (statusFilter === 'needs_review' && m.reviewed_approved) return false;
    return true;
  });

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/meetings/${deleteTarget.id}`, { method: 'DELETE' });
      onDeleted(deleteTarget.id);
      if (selectedMeeting?.id === deleteTarget.id) {
        onSelectMeeting(null);
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">All Meetings</h2>
          <p className="mt-1 text-sm text-slate-600">
            Review meeting history, inspect AI summaries, or manage extracted records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search meetings..."
              className="rounded-lg border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['all', 'approved', 'needs_review'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'all' ? 'All' : tab === 'approved' ? 'Approved' : 'Needs Review'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Meetings List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">No meetings found</p>
          <p className="mt-1 text-sm text-slate-500">
            {meetings.length === 0
              ? 'Upload your first transcript to generate summaries and workflows.'
              : 'Try adjusting your search or filter criteria.'}
          </p>
          {meetings.length === 0 && (
            <button
              type="button"
              onClick={() => onNavigate('new-meeting')}
              className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Upload Transcript
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Meeting</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Participants</th>
                  <th className="py-3 px-4 text-right">Action Items</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 max-w-md">
                      <button
                        type="button"
                        onClick={() => {
                          setShowTranscript(false);
                          onSelectMeeting(m);
                        }}
                        className="font-semibold text-slate-900 hover:text-indigo-600 text-left block truncate max-w-sm"
                      >
                        {m.title}
                      </button>
                      <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">
                        {m.summary || 'Pending AI analysis'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {m.meeting_date}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums text-right">
                      {m.participants.length}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums text-right">
                      {m.action_items.length}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {m.reviewed_approved ? (
                        <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                          Approved
                        </span>
                      ) : m.status === 'analyzed' ? (
                        <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                          Needs Review
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                          Uploaded
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowTranscript(false);
                            onSelectMeeting(m);
                          }}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          title="View details"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenReview(m)}
                          className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50"
                          title="Open AI Review"
                        >
                          <Sparkles className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Delete meeting"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Meeting Detail Drawer / Modal */}
      {selectedMeeting && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-900/35 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-slate-200 p-6 lg:p-8 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs text-slate-500 tabular-nums">
                  {selectedMeeting.meeting_date} · Source: {selectedMeeting.source_type.toUpperCase()} ·{' '}
                  {selectedMeeting.ai_model || 'AI'}
                </p>
                <h3 className="mt-1 text-xl font-bold text-slate-900">{selectedMeeting.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectMeeting(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close detail view"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quick Workflow Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenReview(selectedMeeting)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{selectedMeeting.reviewed_approved ? 'Edit Review' : 'Review & Approve'}</span>
              </button>
              {selectedMeeting.reviewed_approved && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('email-recaps', selectedMeeting.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Mail className="h-3.5 w-3.5 text-indigo-600" />
                    <span>Send Email Recap</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('calendar', selectedMeeting.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                    <span>Schedule Follow-up</span>
                  </button>
                </>
              )}
            </div>

            {/* Summary & Highlights */}
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-slate-900">AI Summary</h4>
              <p className="text-sm leading-relaxed text-slate-700">
                {selectedMeeting.summary || 'No summary generated yet.'}
              </p>
              {selectedMeeting.key_topics.length > 0 && (
                <p className="text-xs text-slate-500">
                  <strong className="text-slate-700">Topics:</strong>{' '}
                  {selectedMeeting.key_topics.join(' · ')}
                </p>
              )}
            </div>

            {selectedMeeting.key_highlights.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold text-slate-900">Key Highlights</h4>
                <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
                  {selectedMeeting.key_highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Decisions */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Decisions ({selectedMeeting.decisions.length})
              </h4>
              {selectedMeeting.decisions.length === 0 ? (
                <p className="text-xs text-slate-500">No decisions recorded.</p>
              ) : (
                <ul className="space-y-2">
                  {selectedMeeting.decisions.map((d, i) => (
                    <li key={i} className="rounded-lg border border-slate-200 p-3 text-sm text-slate-800">
                      <p className="font-medium">{d.description}</p>
                      {d.rationale && (
                        <p className="mt-1 text-xs text-slate-500">Rationale: {d.rationale}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Action Items */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Action Items ({selectedMeeting.action_items.length})
              </h4>
              {selectedMeeting.action_items.length === 0 ? (
                <p className="text-xs text-slate-500">No action items extracted.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {selectedMeeting.action_items.map((a, i) => (
                    <div key={i} className="p-3 flex items-center justify-between gap-3 text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{a.task}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {a.owner || 'Unassigned'} · Due {a.deadline || 'TBD'} · {a.status}
                        </p>
                      </div>
                      <span className="text-xs font-medium text-indigo-700 shrink-0">
                        {a.priority}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Participants */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Users className="h-4 w-4 text-slate-500" />
                <span>Participants ({selectedMeeting.participants.length})</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selectedMeeting.participants.map((p, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                    <p className="font-semibold text-slate-900">{p.name}</p>
                    {p.responsibilities && (
                      <p className="mt-0.5 text-slate-500">{p.responsibilities}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Transcript Toggle */}
            <div className="pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowTranscript((v) => !v)}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                {showTranscript ? 'Hide Source Transcript' : 'View Source Transcript'}
              </button>
              {showTranscript && (
                <pre className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-72 overflow-y-auto">
                  {selectedMeeting.transcript}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Meeting Record"
        description={`Are you sure you want to delete "${deleteTarget?.title}"? All associated decisions, action items, and summaries will be permanently removed.`}
        confirmLabel="Delete Meeting"
        variant="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
