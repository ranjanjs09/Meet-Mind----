import React, { useCallback, useEffect, useState } from 'react';
import { DashboardLayout } from './layouts/DashboardLayout';
import { apiRequest, setSessionToken } from './lib/api';
import {
  clearGoogleToken,
  getConnectedGoogleEmail,
  googleDisconnect,
  googleSignIn,
  initGoogleAuth,
  setGoogleTokenScopes,
} from './lib/firebase';
import { ActionItemsPage } from './pages/ActionItemsPage';
import { AiReviewPage } from './pages/AiReviewPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuthPage } from './pages/AuthPage';
import { CalendarPage } from './pages/CalendarPage';
import { DashboardPage } from './pages/DashboardPage';
import { EmailRecapsPage } from './pages/EmailRecapsPage';
import { MeetingsPage } from './pages/MeetingsPage';
import { NewMeetingPage } from './pages/NewMeetingPage';
import { SettingsPage } from './pages/SettingsPage';
import { SummariesPage } from './pages/SummariesPage';
import type {
  ActionItem,
  AiEngineStatus,
  DashboardAnalytics,
  Meeting,
  NavView,
  User,
} from './types';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [googleConnectedEmail, setGoogleConnectedEmail] = useState<string | null>(null);
  const [hasGmailPermission, setHasGmailPermission] = useState<boolean>(false);
  const [hasCalendarPermission, setHasCalendarPermission] = useState<boolean>(false);
  const [aiEngines, setAiEngines] = useState<AiEngineStatus>({
    groq_configured: false,
    gemini_configured: true,
  });

  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [tasks, setTasks] = useState<ActionItem[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const [reviewMeeting, setReviewMeeting] = useState<Meeting | null>(null);
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [workflowMeetingId, setWorkflowMeetingId] = useState<number | null>(null);

  useEffect(() => {
    const unsub = initGoogleAuth(
      (gUser) => {
        setGoogleConnectedEmail(gUser.email);
      },
      () => {
        setGoogleConnectedEmail(null);
        setHasGmailPermission(false);
        setHasCalendarPermission(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => {
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('application/json')) return null;
        return r.json();
      })
      .then((d) => {
        if (d?.ai_engines) setAiEngines(d.ai_engines);
      })
      .catch(() => {});
  }, []);

  const refreshWorkspaceData = useCallback(async () => {
    if (!user) return;
    setLoadingWorkspace(true);
    try {
      const [analyticsRes, meetingsRes, tasksRes] = await Promise.all([
        apiRequest<DashboardAnalytics>('/api/analytics/dashboard'),
        apiRequest<{ meetings: Meeting[] }>('/api/meetings'),
        apiRequest<{ tasks: ActionItem[] }>('/api/tasks'),
      ]);
      setAnalytics(analyticsRes);
      setMeetings(meetingsRes.meetings);
      setTasks(tasksRes.tasks);
    } catch (err) {
      console.error('Failed to load workspace data:', err);
    } finally {
      setLoadingWorkspace(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshWorkspaceData();
    }
  }, [user, refreshWorkspaceData]);

  const handleNavigate = (view: NavView, meetingId?: number) => {
    if (meetingId) {
      setWorkflowMeetingId(meetingId);
    } else if (view !== 'email-recaps' && view !== 'calendar') {
      setWorkflowMeetingId(null);
    }
    setActiveView(view);
  };

  const handleOpenReview = (meeting: Meeting) => {
    setReviewMeeting(meeting);
    setSelectedMeeting(null);
    setActiveView('ai-review');
  };

  const handleOpenMeetingDetail = (meeting: Meeting) => {
    setSelectedMeeting(meeting);
    setActiveView('meetings');
  };

  const handleConnectGoogle = async (forceConsent = true) => {
    const { user: gUser } = await googleSignIn(forceConsent);
    setGoogleConnectedEmail(gUser.email);

    let gmailOk = true;
    let calOk = true;
    try {
      const scopeRes = await apiRequest<{
        valid: boolean;
        has_gmail_send: boolean;
        has_calendar_events: boolean;
      }>('/api/integrations/verify-google-token', {
        method: 'POST',
        includeGoogleToken: true,
      });
      if (scopeRes.valid) {
        gmailOk = scopeRes.has_gmail_send;
        calOk = scopeRes.has_calendar_events;
      }
    } catch {
      // Keep default optimistic scope flags if tokeninfo lookup transiently fails
    }

    setGoogleTokenScopes(gmailOk, calOk);
    setHasGmailPermission(gmailOk);
    setHasCalendarPermission(calOk);

    await apiRequest('/api/integrations/google-status', {
      method: 'POST',
      body: JSON.stringify({
        account_email: gUser.email,
        connection_status: 'connected',
      }),
    });
  };

  const handleDisconnectGoogle = async () => {
    await googleDisconnect();
    setGoogleConnectedEmail(null);
    setHasGmailPermission(false);
    setHasCalendarPermission(false);
    await apiRequest('/api/integrations/google-status', {
      method: 'POST',
      body: JSON.stringify({
        account_email: null,
        connection_status: 'disconnected',
      }),
    });
  };

  const handleGoogleTokenExpired = () => {
    clearGoogleToken();
    setGoogleConnectedEmail(null);
    setHasGmailPermission(false);
    setHasCalendarPermission(false);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network failure
    }
    await googleDisconnect().catch(() => {});
    setSessionToken(null);
    setUser(null);
    setGoogleConnectedEmail(null);
    setHasGmailPermission(false);
    setHasCalendarPermission(false);
    setAnalytics(null);
    setMeetings([]);
    setTasks([]);
    setActiveView('dashboard');
  };

  if (!user) {
    return (
      <AuthPage
        onAuthenticated={(loggedInUser, gEmail, scopes) => {
          setUser(loggedInUser);
          const connectedEmail = gEmail || getConnectedGoogleEmail();
          setGoogleConnectedEmail(connectedEmail);
          if (connectedEmail) {
            setHasGmailPermission(scopes?.hasGmailSend ?? true);
            setHasCalendarPermission(scopes?.hasCalendarEvents ?? true);
          }
          setActiveView('dashboard');
        }}
      />
    );
  }

  return (
    <DashboardLayout
      user={user}
      activeView={activeView}
      googleConnectedEmail={googleConnectedEmail}
      onNavigate={(v) => handleNavigate(v)}
      onLogout={handleLogout}
    >
      {activeView === 'dashboard' && (
        <DashboardPage
          analytics={analytics}
          loading={loadingWorkspace}
          onNavigate={(v) => handleNavigate(v)}
          onOpenReview={handleOpenReview}
          onOpenMeeting={handleOpenMeetingDetail}
        />
      )}

      {activeView === 'new-meeting' && (
        <NewMeetingPage
          aiEngines={aiEngines}
          onAnalysisComplete={async (meeting) => {
            await refreshWorkspaceData();
            setReviewMeeting(meeting);
            setActiveView('ai-review');
          }}
        />
      )}

      {activeView === 'ai-review' && (
        <AiReviewPage
          meeting={reviewMeeting}
          onMeetingUpdated={async (updated) => {
            setReviewMeeting(updated);
            await refreshWorkspaceData();
          }}
          onNavigate={handleNavigate}
        />
      )}

      {activeView === 'meetings' && (
        <MeetingsPage
          meetings={meetings}
          selectedMeeting={selectedMeeting}
          onSelectMeeting={setSelectedMeeting}
          onOpenReview={handleOpenReview}
          onNavigate={handleNavigate}
          onDeleted={async () => {
            await refreshWorkspaceData();
          }}
        />
      )}

      {activeView === 'summaries' && (
        <SummariesPage
          meetings={meetings}
          onOpenMeeting={handleOpenMeetingDetail}
          onNavigate={(v) => handleNavigate(v)}
        />
      )}

      {activeView === 'action-items' && (
        <ActionItemsPage tasks={tasks} onRefresh={refreshWorkspaceData} />
      )}

      {activeView === 'email-recaps' && (
        <EmailRecapsPage
          meetings={meetings}
          initialMeetingId={workflowMeetingId}
          userEmail={user.email}
          googleConnectedEmail={googleConnectedEmail}
          hasGmailPermission={hasGmailPermission}
          onConnectGoogle={handleConnectGoogle}
          onGoogleTokenExpired={handleGoogleTokenExpired}
          onOpenReview={handleOpenReview}
        />
      )}

      {activeView === 'calendar' && (
        <CalendarPage
          meetings={meetings}
          initialMeetingId={workflowMeetingId}
          googleConnectedEmail={googleConnectedEmail}
          hasCalendarPermission={hasCalendarPermission}
          onConnectGoogle={handleConnectGoogle}
          onGoogleTokenExpired={handleGoogleTokenExpired}
          onOpenReview={handleOpenReview}
          onRefreshDashboard={refreshWorkspaceData}
        />
      )}

      {activeView === 'analytics' && <AnalyticsPage analytics={analytics} />}

      {activeView === 'settings' && (
        <SettingsPage
          user={user}
          googleConnectedEmail={googleConnectedEmail}
          aiEngines={aiEngines}
          onUserUpdated={setUser}
          onConnectGoogle={handleConnectGoogle}
          onDisconnectGoogle={handleDisconnectGoogle}
          onLogout={handleLogout}
        />
      )}
    </DashboardLayout>
  );
}
