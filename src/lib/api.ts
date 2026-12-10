import { getGoogleAccessToken } from './firebase';

// Session token held exclusively in memory (never localStorage/sessionStorage)
let sessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { includeGoogleToken?: boolean } = {}
): Promise<T> {
  const { includeGoogleToken, headers: customHeaders, body, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }

  if (includeGoogleToken) {
    const gToken = getGoogleAccessToken();
    if (gToken) {
      headers.set('X-Google-Access-Token', gToken);
    }
  }

  if (typeof body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers,
      body,
    });
  } catch (networkErr) {
    // Retry once after a short pause if the dev server or proxy briefly reset the socket
    const isNetworkTypeError = networkErr instanceof TypeError;
    if (isNetworkTypeError && !(body instanceof FormData)) {
      await new Promise((r) => setTimeout(r, 650));
      try {
        res = await fetch(path, {
          ...rest,
          headers,
          body,
        });
      } catch {
        throw new Error(
          'Unable to reach the MeetMind server right now (network connection interrupted). Please try again.'
        );
      }
    } else {
      throw new Error(
        'Unable to reach the MeetMind server right now (network connection interrupted). Please check your file or try again.'
      );
    }
  }

  const rawText = await res.text();
  const contentType = res.headers.get('content-type') || '';
  const trimmed = rawText.trim();

  let data: Record<string, unknown> = {};
  if (trimmed) {
    try {
      data = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      const looksLikeHtml =
        contentType.includes('text/html') || /^<!doctype\s+html/i.test(trimmed) || /^<html/i.test(trimmed);
      if (looksLikeHtml) {
        throw new Error(
          `Server returned an HTML page instead of JSON (${res.status}). Please wait a moment and try again.`
        );
      }
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`);
      }
      throw new Error('Received an invalid non-JSON response from the server.');
    }
  }

  if (!res.ok) {
    const errPayload = data.error;
    const errMessage =
      typeof errPayload === 'string'
        ? errPayload
        : typeof (errPayload as { message?: unknown } | undefined)?.message === 'string'
          ? ((errPayload as { message: string }).message)
          : `Request failed (${res.status})`;
    throw new Error(errMessage);
  }
  return data as T;
}

export const SAMPLE_TRANSCRIPTS = [
  {
    id: 'sprint-dev',
    label: 'Project Development Meeting (.txt)',
    title: 'Project Development & API Integration Sync',
    meeting_date: '2026-12-09',
    participants: 'Rahul, Priya, Ananya, Karthik',
    description: 'Weekly engineering checkpoint covering backend REST endpoints, database schema, and frontend integration.',
    transcript: `Rahul (Tech Lead): Good morning everyone. Let's review our progress on the MeetMind platform before Friday's milestone.
Priya (Backend Engineer): The authentication endpoints and SQLite relational tables are passing all integration tests. However, we still need to finalize the structured JSON schema validation for the AI extraction route.
Rahul: Agreed. Let's make a firm decision: we will complete and lock the backend REST API before starting the frontend dashboard integration so we don't have schema drift.
Ananya (Frontend Engineer): That makes sense—having stable TypeScript interfaces will save us two days of rework. I'll build the transcript upload page and the Human-in-the-Loop AI review screen once the API contract is locked.
Rahul: Great. Priya, can you complete the backend API and Pydantic/Zod schema validation by December 15, 2026? That's High priority.
Priya: Yes, I'll deliver the complete API by 2026-12-15.
Karthik (QA & Integrations): I've set up the Gmail and Google Calendar test workspace. I will write end-to-end integration tests for email recap previews and calendar event creation by December 18, 2026.
Ananya: I will finish the analytics charts with Recharts by December 19, 2026, medium priority.
Rahul: Awesome. Let's schedule a Project Progress Review follow-up meeting on 2026-12-16 at 10:30 to verify API readiness before full integration.`,
  },
  {
    id: 'vtt-capstone',
    label: 'B.Tech Capstone Evaluation Prep (.vtt)',
    title: 'Capstone Evaluation & Demo Readiness Review',
    meeting_date: '2026-12-09',
    participants: 'Dr. Mehta, Sneha, Arjun',
    description: 'WebVTT recording transcript reviewing capstone architecture and ambiguous deliverables for human review.',
    transcript: `WEBVTT

00:00:04.120 --> 00:00:11.400
<v Dr. Mehta>Let's review your MeetMind B.Tech Computer Science AI/ML project readiness for next week's panel.</v>

00:00:12.000 --> 00:00:21.500
<v Sneha>We implemented the transcript ingestion pipeline for both plain text and WebVTT files, along with real-time AI extraction and human-in-the-loop verification.</v>

00:00:22.100 --> 00:00:31.800
<v Dr. Mehta>Good. One key decision: during the live demo, always require human approval before triggering Gmail or Google Calendar mutations so no automated hallucination goes out.</v>

00:00:32.400 --> 00:00:42.000
<v Arjun>Understood. We also need someone to prepare the architecture diagram slides and update the deployment guide in the README before the final viva.</v>

00:00:43.000 --> 00:00:50.200
<v Sneha>I will compile the three sample meeting transcripts and benchmark accuracy metrics by December 14, 2026.</v>

00:00:51.000 --> 00:00:58.500
<v Dr. Mehta>Also remember to schedule a dry-run presentation sometime next week once everyone confirms their availability.</v>`,
  },
  {
    id: 'product-launch',
    label: 'Q1 Product Launch Planning (.txt)',
    title: 'Q1 Customer Onboarding & Security Audit',
    meeting_date: '2026-12-08',
    participants: 'Meera, Vikram, Devika',
    description: 'Cross-functional launch planning covering customer onboarding, security review, and release timeline.',
    transcript: `Meera (Product Manager): Thanks for joining. Our objective today is to finalize the Q1 customer onboarding checklist and security sign-off.
Vikram (Security Lead): I reviewed the OAuth token handling and password hashing setup. We decided to keep all Google OAuth access tokens strictly in browser memory rather than localStorage to harden session security.
Devika (Customer Success): Customers love the meeting recap preview. Can we add a CSV/JSON export or task filter by priority on the Action Items page?
Meera: Yes, let's include priority and owner filters on Action Items for launch. Devika, please prepare the customer onboarding guide by December 16, 2026 (Medium priority).
Vikram: I will complete the security penetration checklist and verify rate limiting by December 13, 2026 (High priority).
Meera: Let's hold a launch go/no-go check-in on December 17, 2026 at 15:00.`,
  },
];
