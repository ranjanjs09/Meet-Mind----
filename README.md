# MeetMind — Turning Meetings into Actionable Workflows

MeetMind is a full-stack AI-powered meeting intelligence and workflow automation platform. It transforms `.txt` and `.vtt` meeting transcripts into structured summaries, grounded decisions, prioritized action items, Gmail recaps, and Google Calendar follow-up events with Human-in-the-Loop validation.

## Key Features

- **Authentication & Workspace Isolation**: Email/password registration, sign-in, password reset token recovery, profile updates, and Sign in with Google. Passwords are hashed with `scrypt` and per-user salts.
- **Transcript Ingestion & WebVTT Parsing**: Upload `.txt` or `.vtt` files (up to 2 MB), paste transcripts directly, or load sample transcripts.
- **AI Meeting Intelligence Engine**: Uses Gemini 4 Hydrogen (`@google/genai`) by default and optionally Groq (`llama-3.3-70b-versatile` when `GROQ_API_KEY` is configured). All outputs are validated against a strict `Zod` schema and never fabricate missing owners or deadlines.
- **Human-in-the-Loop Validation**: Review and edit summaries, approve/reject decisions, assign missing owners or deadlines, and confirm extracted workflows before dispatching emails or calendar invites.
- **Action Item Management**: Search and filter tasks by priority, status, owner, and deadline window.
- **Gmail & Google Calendar Automation**: Preview and send approved meeting recaps through Gmail API, and create/sync follow-up events on Google Calendar.
- **Live Analytics**: Recharts visualizations computed directly from relational SQL database records.

## Running Locally (macOS / Linux)

```bash
npm install
cp .env.example .env
# Add GEMINI_API_KEY (and optional GROQ_API_KEY) to .env
npm run dev
```

Open `http://localhost:3000`.

### Production Build

```bash
npm run build
NODE_ENV=production npm start
```

## REST API Endpoints

- `POST /api/auth/register` — Create user account
- `POST /api/auth/login` — Authenticate with email and password
- `POST /api/auth/google` — Verify Google OAuth token and issue session
- `POST /api/auth/forgot-password` / `POST /api/auth/reset-password` — Password recovery
- `GET /api/auth/me` / `PUT /api/auth/profile` — Profile management
- `POST /api/meetings/upload` — Upload `.txt`/`.vtt` or paste transcript
- `POST /api/ai/analyze` — Run structured AI extraction
- `POST /api/ai/review` — Save Human-in-the-Loop edits and approval
- `GET /api/meetings`, `GET /api/meetings/:id`, `DELETE /api/meetings/:id`
- `GET /api/tasks`, `PUT /api/tasks/:id`, `DELETE /api/tasks/:id`
- `POST /api/email/preview`, `POST /api/email/send`, `GET /api/email/history`
- `GET /api/calendar/events`, `POST /api/calendar/events`, `DELETE /api/calendar/events/:id`
- `GET /api/analytics/dashboard` — Real-time KPI and chart aggregations
