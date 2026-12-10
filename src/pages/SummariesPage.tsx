import React, { useState } from 'react';
import { ArrowRight, Search, Sparkles } from 'lucide-react';
import type { Meeting, NavView } from '../types';

interface SummariesPageProps {
  meetings: Meeting[];
  onOpenMeeting: (meeting: Meeting) => void;
  onNavigate: (view: NavView) => void;
}

export const SummariesPage: React.FC<SummariesPageProps> = ({
  meetings,
  onOpenMeeting,
  onNavigate,
}) => {
  const [search, setSearch] = useState('');

  const summarized = meetings.filter((m) => {
    if (!m.summary) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const hay = `${m.title} ${m.summary} ${m.key_topics.join(' ')} ${m.decisions
      .map((d) => d.description)
      .join(' ')}`.toLowerCase();
    return hay.includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">AI Summaries</h2>
          <p className="mt-1 text-sm text-slate-600">
            Browse executive summaries, key discussions, highlights, and verified decisions across meetings.
          </p>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search summaries & topics..."
            className="rounded-lg border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {summarized.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <Sparkles className="h-8 w-8 text-indigo-500 mx-auto" />
          <p className="mt-3 text-base font-semibold text-slate-900">No AI summaries available</p>
          <p className="mt-1 text-sm text-slate-500">
            Analyze a meeting transcript to generate structured summaries and highlights.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('new-meeting')}
            className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Analyze Meeting
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {summarized.map((m) => (
            <article
              key={m.id}
              className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                  <span>{m.meeting_date} · {m.ai_model || 'AI'}</span>
                  <span className={m.reviewed_approved ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                    {m.reviewed_approved ? 'Verified' : 'Needs Review'}
                  </span>
                </div>

                <h3 className="text-lg font-semibold text-slate-900">{m.title}</h3>
                <p className="text-sm leading-relaxed text-slate-700">{m.summary}</p>

                {m.key_topics.length > 0 && (
                  <p className="text-xs text-slate-500">
                    <strong className="text-slate-700">Topics:</strong> {m.key_topics.join(' · ')}
                  </p>
                )}

                {m.key_highlights.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-xs font-semibold text-slate-700 mb-1.5">Key Highlights</p>
                    <ul className="list-disc pl-4 text-xs text-slate-600 space-y-1">
                      {m.key_highlights.slice(0, 3).map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {m.decisions.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-xs font-semibold text-slate-700 mb-1.5">
                      Decisions ({m.decisions.length})
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600">
                      {m.decisions.slice(0, 2).map((d, i) => (
                        <li key={i}>• {d.description}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-xs text-slate-500 tabular-nums">
                  {m.action_items.length} action items
                </span>
                <button
                  type="button"
                  onClick={() => onOpenMeeting(m)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  <span>Open Full Details</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
