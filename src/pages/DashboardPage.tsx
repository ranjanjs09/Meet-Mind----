import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FilePlus2,
  FolderKanban,
  ListTodo,
  Sparkles,
} from 'lucide-react';
import type { DashboardAnalytics, Meeting, NavView } from '../types';

interface DashboardPageProps {
  analytics: DashboardAnalytics | null;
  loading: boolean;
  onNavigate: (view: NavView) => void;
  onOpenReview: (meeting: Meeting) => void;
  onOpenMeeting: (meeting: Meeting) => void;
}

const PIE_COLORS = ['#4f46e5', '#cbd5e1'];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  analytics,
  loading,
  onNavigate,
  onOpenReview,
  onOpenMeeting,
}) => {
  if (loading && !analytics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-72 rounded-xl border border-slate-200 bg-white animate-pulse" />
          <div className="h-72 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      </div>
    );
  }

  const stats = analytics?.stats ?? {
    total_meetings: 0,
    meetings_processed: 0,
    total_action_items: 0,
    pending_tasks: 0,
    completed_tasks: 0,
    upcoming_meetings: 0,
  };

  const kpis = [
    { label: 'Total Meetings', value: stats.total_meetings, icon: FolderKanban },
    { label: 'Meetings Processed', value: stats.meetings_processed, icon: Sparkles },
    { label: 'Total Action Items', value: stats.total_action_items, icon: ListTodo },
    { label: 'Pending Tasks', value: stats.pending_tasks, icon: Clock },
    { label: 'Completed Tasks', value: stats.completed_tasks, icon: CheckCircle2 },
    { label: 'Upcoming Meetings', value: stats.upcoming_meetings, icon: Calendar },
  ];

  const activityData = analytics?.charts.activity_trend ?? [];
  const taskPieData = analytics?.charts.task_completion ?? [];
  const hasTasksForPie = taskPieData.some((d) => d.value > 0);
  const recentMeetings = analytics?.recent_meetings ?? [];
  const recentSummaries = recentMeetings.filter((m) => Boolean(m.summary));
  const pendingTasks = analytics?.pending_action_items ?? [];
  const upcomingFollowUps = analytics?.upcoming_follow_ups ?? [];

  return (
    <div className="space-y-8">
      {/* Workspace Intro + Primary Workflow Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Meeting Intelligence Overview
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Track processed transcripts, verified decisions, pending tasks, and scheduled follow-ups.
          </p>
        </div>
        {stats.total_meetings === 0 && (
          <button
            type="button"
            onClick={() => onNavigate('new-meeting')}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>Analyze First Transcript</span>
          </button>
        )}
      </div>

      {/* 6 Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                <Icon className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Charts Row: Meeting Activity & Task Completion */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Meeting Activity</h3>
              <p className="text-xs text-slate-500">
                Meetings analyzed and action items extracted by meeting date
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Full Analytics</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {activityData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activityData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="meetmindActivityFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="action_items"
                    name="Action Items"
                    stroke="#4f46e5"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#meetmindActivityFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="meetings"
                    name="Meetings"
                    stroke="#7c3aed"
                    strokeWidth={2}
                    fillOpacity={0}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700">No meeting activity recorded yet</p>
              <p className="mt-1 text-xs text-slate-500 max-w-xs">
                Upload or paste a meeting transcript to see real-time extraction trends.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('new-meeting')}
                className="mt-4 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Upload Transcript
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Task Completion</h3>
            <p className="text-xs text-slate-500">Completed vs pending action items</p>
          </div>

          {hasTasksForPie ? (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={taskPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={3}
                    >
                      {taskPieData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 flex items-center justify-center gap-6 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <span className="h-2.5 w-2.5 rounded-sm bg-indigo-600" />
                  Completed ({stats.completed_tasks})
                </span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
                  Pending ({stats.pending_tasks})
                </span>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700">No tasks extracted yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Action items extracted by AI will populate your completion breakdown.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Dashboard Sections Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Meetings */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Recent Meetings</h3>
            <button
              type="button"
              onClick={() => onNavigate('meetings')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              View All
            </button>
          </div>
          {recentMeetings.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No meetings yet. Create your first meeting to begin.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentMeetings.map((meeting) => (
                <div
                  key={meeting.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenMeeting(meeting)}
                      className="text-sm font-semibold text-slate-900 hover:text-indigo-600 truncate block text-left"
                    >
                      {meeting.title}
                    </button>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {meeting.meeting_date} · {meeting.participants.length} participants ·{' '}
                      {meeting.action_items.length} tasks
                    </p>
                  </div>
                  {!meeting.reviewed_approved && meeting.status === 'analyzed' ? (
                    <button
                      type="button"
                      onClick={() => onOpenReview(meeting)}
                      className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap shrink-0"
                    >
                      Needs Review
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
                      {meeting.reviewed_approved ? 'Approved' : 'Uploaded'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent AI Summaries */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Recent AI Summaries</h3>
            <button
              type="button"
              onClick={() => onNavigate('summaries')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Browse Summaries
            </button>
          </div>
          {recentSummaries.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              AI-generated summaries will appear here once a transcript is analyzed.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentSummaries.slice(0, 4).map((m) => (
                <div key={m.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenMeeting(m)}
                      className="text-sm font-semibold text-slate-900 hover:text-indigo-600 truncate text-left"
                    >
                      {m.title}
                    </button>
                    <span className="text-xs text-slate-400 tabular-nums shrink-0">
                      {m.meeting_date}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {m.summary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Pending Action Items */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Pending Action Items</h3>
            <button
              type="button"
              onClick={() => onNavigate('action-items')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Manage Tasks
            </button>
          </div>
          {pendingTasks.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No pending action items. You are all caught up.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingTasks.map((task) => (
                <div
                  key={task.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{task.task}</p>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      Owner: {task.owner || 'Unassigned'} · Due: {task.deadline || 'TBD'} ·{' '}
                      {task.meeting_title}
                    </p>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-medium shrink-0 ${
                      task.priority === 'High'
                        ? 'bg-red-50 text-red-700'
                        : task.priority === 'Medium'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {task.priority}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming Follow-ups */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Upcoming Follow-ups</h3>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Open Calendar
            </button>
          </div>
          {upcomingFollowUps.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No upcoming follow-up meetings scheduled yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingFollowUps.map((ev) => (
                <div
                  key={ev.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{ev.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {ev.event_date} at {ev.event_time} ({ev.duration_minutes}m)
                    </p>
                  </div>
                  <span className="text-xs font-medium text-indigo-600 shrink-0">
                    {ev.google_event_id ? 'Google Synced' : 'Scheduled'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
