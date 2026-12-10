export type NavView =
  | 'dashboard'
  | 'new-meeting'
  | 'meetings'
  | 'summaries'
  | 'action-items'
  | 'calendar'
  | 'email-recaps'
  | 'analytics'
  | 'settings'
  | 'ai-review';

export interface User {
  id: number;
  name: string;
  email: string;
  auth_provider: string;
  avatar_url: string | null;
  created_at: string;
}

export interface Decision {
  id?: number;
  meeting_id?: number;
  description: string;
  rationale: string | null;
  approved: number; // 1 approved, 0 pending, -1 rejected
}

export interface ActionItem {
  id?: number;
  meeting_id?: number;
  meeting_title?: string;
  meeting_date?: string;
  reviewed_approved?: number;
  task: string;
  owner: string | null;
  deadline: string | null;
  priority: 'High' | 'Medium' | 'Low';
  status: 'Pending' | 'Completed';
  confidence: number;
  approved: number;
  created_at?: string;
}

export interface Participant {
  id?: number;
  meeting_id?: number;
  name: string;
  responsibilities: string;
}

export interface FollowUp {
  required: boolean;
  meeting_title: string | null;
  date: string | null;
  time: string | null;
  unresolved_topics: string[];
}

export type IssueField =
  | 'title'
  | 'meeting_date'
  | 'participants'
  | 'follow_up_title'
  | 'follow_up_date'
  | 'follow_up_time'
  | 'action_item'
  | 'other';

export interface MeetingIssue {
  id: string;
  field: IssueField;
  issue_description: string;
  metadata_value: string | null;
  transcript_value: string | null;
  recommended_resolution: string;
  selected_source: 'metadata' | 'transcript' | 'custom' | null;
  resolved_value: string | null;
  approval_status: 'pending' | 'approved' | 'rejected';
}

export interface Meeting {
  id: number;
  user_id: number;
  title: string;
  description: string;
  transcript: string;
  source_type: string;
  summary: string;
  key_topics: string[];
  key_highlights: string[];
  important_discussions: string[];
  follow_up: FollowUp;
  missing_info_warnings: string[];
  issues: MeetingIssue[];
  metadata_snapshot?: {
    title: string;
    meeting_date: string;
    participants: string[];
  };
  requires_review: boolean;
  reviewed_approved: boolean;
  ai_model: string;
  status: string;
  meeting_date: string;
  created_at: string;
  decisions: Decision[];
  action_items: ActionItem[];
  participants: Participant[];
}

export interface EmailRecapLog {
  id: number;
  meeting_id: number;
  meeting_title: string;
  recipients: string[];
  subject: string;
  body: string;
  status: string;
  gmail_message_id: string | null;
  error_message?: string | null;
  sent_at: string;
}

export interface LocalCalendarEvent {
  id: number;
  meeting_id: number | null;
  source_meeting_title?: string | null;
  title: string;
  event_date: string;
  event_time: string;
  duration_minutes: number;
  description: string;
  attendees: string[];
  google_event_id: string | null;
  html_link: string | null;
  created_at: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: Array<{ email?: string; responseStatus?: string }>;
}

export interface DashboardAnalytics {
  stats: {
    total_meetings: number;
    meetings_processed: number;
    total_action_items: number;
    pending_tasks: number;
    completed_tasks: number;
    upcoming_meetings: number;
  };
  charts: {
    meetings_per_week: Array<{ week: string; meetings: number }>;
    activity_trend: Array<{ date: string; meetings: number; action_items: number }>;
    priority_distribution: Array<{ priority: string; count: number }>;
    task_completion: Array<{ name: string; value: number }>;
    team_productivity: Array<{ owner: string; completed: number; pending: number }>;
  };
  recent_meetings: Meeting[];
  pending_action_items: ActionItem[];
  upcoming_follow_ups: LocalCalendarEvent[];
}

export interface AiEngineStatus {
  groq_configured: boolean;
  gemini_configured: boolean;
}
