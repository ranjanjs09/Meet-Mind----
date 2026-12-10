import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  createSession,
  deleteSession,
  hashPassword,
  hashToken,
  requireAuth,
  verifyPassword,
  type AuthRequest,
} from './server/auth.ts';
import { db } from './server/db.ts';
import {
  AiServiceError,
  buildReconciledIssues,
  IssueFieldSchema,
  parseVttTranscript,
  runMeetingIntelligence,
  type ReconciledIssue,
} from './server/ai.ts';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '4mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.txt' || ext === '.vtt') {
      cb(null, true);
    } else {
      cb(new Error('Only .txt and .vtt transcript files are supported.'));
    }
  },
});

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function safeParseResponseJson<T>(response: globalThis.Response): Promise<T | null> {
  try {
    const raw = await response.text();
    if (!raw || !raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function inspectGoogleTokenScopes(accessToken: string): Promise<{
  scopes: string[];
  hasGmailSend: boolean;
  hasCalendarEvents: boolean;
}> {
  try {
    const url = new URL('https://oauth2.googleapis.com/tokeninfo');
    url.searchParams.set('access_token', accessToken);
    const infoRes = await fetch(url.toString());
    if (!infoRes.ok) {
      return { scopes: [], hasGmailSend: false, hasCalendarEvents: false };
    }
    const infoJson = await safeParseResponseJson<{ scope?: string }>(infoRes);
    const scopes = (infoJson?.scope || '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const hasGmailSend =
      scopes.includes('https://www.googleapis.com/auth/gmail.send') ||
      scopes.includes('https://mail.google.com/') ||
      scopes.includes('https://www.googleapis.com/auth/gmail.compose') ||
      scopes.includes('https://www.googleapis.com/auth/gmail.modify');
    const hasCalendarEvents =
      scopes.includes('https://www.googleapis.com/auth/calendar.events') ||
      scopes.includes('https://www.googleapis.com/auth/calendar');
    return { scopes, hasGmailSend, hasCalendarEvents };
  } catch {
    return { scopes: [], hasGmailSend: false, hasCalendarEvents: false };
  }
}

function hydrateMeeting(row: Record<string, unknown>) {
  const id = Number(row.id);
  const decisions = db
    .prepare(`SELECT id, meeting_id, description, rationale, approved FROM decisions WHERE meeting_id = ? ORDER BY id ASC`)
    .all(id);
  const actionItems = db
    .prepare(
      `SELECT id, meeting_id, task, owner, deadline, priority, status, confidence, approved, created_at
       FROM action_items WHERE meeting_id = ? ORDER BY id ASC`
    )
    .all(id);
  const participants = db
    .prepare(`SELECT id, meeting_id, name, responsibilities FROM participants WHERE meeting_id = ? ORDER BY id ASC`)
    .all(id);

  return {
    id,
    user_id: Number(row.user_id),
    title: String(row.title),
    description: String(row.description ?? ''),
    transcript: String(row.transcript ?? ''),
    source_type: String(row.source_type ?? 'paste'),
    summary: String(row.summary ?? ''),
    key_topics: safeJsonParse<string[]>(row.key_topics_json as string, []),
    key_highlights: safeJsonParse<string[]>(row.highlights_json as string, []),
    important_discussions: safeJsonParse<string[]>(row.discussions_json as string, []),
    follow_up: safeJsonParse<{
      required: boolean;
      meeting_title: string | null;
      date: string | null;
      time: string | null;
      unresolved_topics: string[];
    }>(row.follow_up_json as string, {
      required: false,
      meeting_title: null,
      date: null,
      time: null,
      unresolved_topics: [],
    }),
    missing_info_warnings: safeJsonParse<string[]>(row.missing_warnings_json as string, []),
    issues: safeJsonParse<ReconciledIssue[]>(row.issues_json as string, []),
    metadata_snapshot: safeJsonParse<{
      title: string;
      meeting_date: string;
      participants: string[];
    }>(row.metadata_snapshot_json as string, {
      title: String(row.title),
      meeting_date: String(row.meeting_date),
      participants: participants.map((p) => String((p as { name?: string }).name ?? '')).filter(Boolean),
    }),
    requires_review: Boolean(row.requires_review),
    reviewed_approved: Boolean(row.reviewed_approved),
    ai_model: String(row.ai_model ?? ''),
    status: String(row.status ?? 'uploaded'),
    meeting_date: String(row.meeting_date),
    created_at: String(row.created_at),
    decisions,
    action_items: actionItems,
    participants,
  };
}

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    ai_engines: {
      groq_configured: Boolean(process.env.GROQ_API_KEY?.trim()),
      gemini_configured: Boolean(
        process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    },
  });
});

// ================= AUTHENTICATION ROUTES =================

const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please provide a valid email address').max(200),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  try {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const insertResult = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, auth_provider) VALUES (?, ?, ?, 'password')`
      )
      .run(parsed.data.name, email, passwordHash);

    const userId = Number(insertResult.lastInsertRowid);
    const token = createSession(userId);
    const user = db
      .prepare(`SELECT id, name, email, auth_provider, avatar_url, created_at FROM users WHERE id = ?`)
      .get(userId);

    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to create account. Please try again.' });
  }
});

const LoginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login credentials.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const userRow = db
      .prepare(
        `SELECT id, name, email, password_hash, auth_provider, avatar_url, created_at FROM users WHERE email = ?`
      )
      .get(email) as
      | {
          id: number;
          name: string;
          email: string;
          password_hash: string | null;
          auth_provider: string;
          avatar_url: string | null;
          created_at: string;
        }
      | undefined;

    if (!userRow || !userRow.password_hash || !verifyPassword(parsed.data.password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = createSession(userRow.id);
    res.json({
      token,
      user: {
        id: userRow.id,
        name: userRow.name,
        email: userRow.email,
        auth_provider: userRow.auth_provider,
        avatar_url: userRow.avatar_url,
        created_at: userRow.created_at,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Sign in failed. Please try again.' });
  }
});

// Verify Google OAuth access token server-side via Google userinfo endpoint and issue MeetMind session
app.post('/api/auth/google', async (req: Request, res: Response) => {
  try {
    const { accessToken } = req.body as { accessToken?: string };
    if (!accessToken || typeof accessToken !== 'string') {
      res.status(400).json({ error: 'Google access token is required.' });
      return;
    }

    const googleRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!googleRes.ok) {
      res.status(401).json({ error: 'Unable to verify Google account credentials.' });
      return;
    }

    const profile = await safeParseResponseJson<{
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    }>(googleRes);

    if (!profile?.email || profile.email_verified === false) {
      res.status(401).json({ error: 'Verified Google email address is required.' });
      return;
    }

    const email = profile.email.toLowerCase();
    const displayName = profile.name?.trim() || email.split('@')[0];
    const avatarUrl = profile.picture || null;

    let userRow = db
      .prepare(`SELECT id, name, email, auth_provider, avatar_url, created_at FROM users WHERE email = ?`)
      .get(email) as
      | { id: number; name: string; email: string; auth_provider: string; avatar_url: string | null; created_at: string }
      | undefined;

    if (!userRow) {
      const insert = db
        .prepare(`INSERT INTO users (name, email, auth_provider, avatar_url) VALUES (?, ?, 'google', ?)`)
        .run(displayName, email, avatarUrl);
      const userId = Number(insert.lastInsertRowid);
      userRow = db
        .prepare(`SELECT id, name, email, auth_provider, avatar_url, created_at FROM users WHERE id = ?`)
        .get(userId) as typeof userRow;
    } else if (avatarUrl && !userRow.avatar_url) {
      db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ?`).run(avatarUrl, userRow.id);
      userRow.avatar_url = avatarUrl;
    }

    const scopeInfo = await inspectGoogleTokenScopes(accessToken);

    // Record Workspace integration connection metadata (never storing access tokens)
    db.prepare(
      `INSERT INTO integrations (user_id, provider, account_email, connection_status, updated_at)
       VALUES (?, 'google_workspace', ?, 'connected', datetime('now'))
       ON CONFLICT(user_id, provider) DO UPDATE SET account_email = excluded.account_email, connection_status = 'connected', updated_at = datetime('now')`
    ).run(userRow!.id, email);

    const token = createSession(userRow!.id);
    res.json({
      token,
      user: userRow,
      granted_scopes: scopeInfo.scopes,
      has_gmail_send: scopeInfo.hasGmailSend,
      has_calendar_events: scopeInfo.hasCalendarEvents,
    });
  } catch (err) {
    console.error('Google auth error:', err);
    res.status(500).json({ error: 'Google sign-in failed.' });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res: Response) => {
  if (req.sessionToken) {
    deleteSession(req.sessionToken);
  }
  res.json({ success: true });
});

app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
  const emailSchema = z.object({ email: z.string().trim().email() });
  const parsed = emailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const userRow = db.prepare(`SELECT id, auth_provider FROM users WHERE email = ?`).get(email) as
    | { id: number; auth_provider: string }
    | undefined;

  if (!userRow) {
    // Return uniform response without leaking whether email exists
    res.json({
      message: 'If an account matches that email, a password reset token has been generated.',
      resetTokenPreview: null,
    });
    return;
  }

  const rawResetToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(rawResetToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  db.prepare(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)`).run(
    tokenHash,
    userRow.id,
    expiresAt
  );

  res.json({
    message: 'Password reset token generated. Enter the reset token below to set a new password.',
    resetTokenPreview: rawResetToken,
  });
});

app.post('/api/auth/reset-password', (req: Request, res: Response) => {
  const resetSchema = z.object({
    token: z.string().trim().min(10),
    newPassword: z.string().min(6, 'Password must be at least 6 characters').max(128),
  });
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }

  const tokenHash = hashToken(parsed.data.token);
  const resetRow = db
    .prepare(`SELECT token_hash, user_id, expires_at, used FROM password_resets WHERE token_hash = ?`)
    .get(tokenHash) as { token_hash: string; user_id: number; expires_at: string; used: number } | undefined;

  if (!resetRow || resetRow.used === 1 || new Date(resetRow.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Reset token is invalid or has expired.' });
    return;
  }

  const newHash = hashPassword(parsed.data.newPassword);
  const tx = db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, resetRow.user_id);
    db.prepare(`UPDATE password_resets SET used = 1 WHERE token_hash = ?`).run(tokenHash);
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(resetRow.user_id);
  });
  tx();

  res.json({ message: 'Your password has been updated. You can now sign in.' });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ user: req.user });
});

app.put('/api/auth/profile', requireAuth, (req: AuthRequest, res: Response) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Name must be between 2 and 100 characters.' });
    return;
  }

  db.prepare(`UPDATE users SET name = ? WHERE id = ?`).run(parsed.data.name, req.user!.id);
  const updated = db
    .prepare(`SELECT id, name, email, auth_provider, avatar_url, created_at FROM users WHERE id = ?`)
    .get(req.user!.id);
  res.json({ user: updated });
});

// ================= MEETINGS & UPLOAD ROUTES =================

app.post(
  '/api/meetings/upload',
  requireAuth,
  (req: AuthRequest, res: Response, next) => {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'Invalid file upload.' });
          return;
        }
        next();
      });
    } else {
      next();
    }
  },
  (req: AuthRequest, res: Response) => {
    try {
      const title = String(req.body.title ?? '').trim();
      const meetingDate = String(req.body.meeting_date ?? '').trim() || new Date().toISOString().slice(0, 10);
      const description = String(req.body.description ?? '').trim();
      const participantsInput = String(req.body.participants ?? '').trim();

      let rawTranscript = String(req.body.transcript ?? '').trim();
      const requestedSourceType = String(req.body.source_type ?? '').trim();
      let sourceType: 'paste' | 'txt' | 'vtt' =
        requestedSourceType === 'txt' || requestedSourceType === 'vtt' ? requestedSourceType : 'paste';

      if (req.file) {
        const ext = path.extname(req.file.originalname).toLowerCase();
        const fileText = req.file.buffer.toString('utf8').trim();
        if (!fileText) {
          res.status(400).json({ error: 'Uploaded transcript file is empty.' });
          return;
        }
        if (ext === '.vtt') {
          sourceType = 'vtt';
          rawTranscript = parseVttTranscript(fileText);
        } else {
          sourceType = 'txt';
          rawTranscript = fileText;
        }
      } else if (rawTranscript.startsWith('WEBVTT') || sourceType === 'vtt') {
        if (rawTranscript.startsWith('WEBVTT')) {
          sourceType = 'vtt';
          rawTranscript = parseVttTranscript(rawTranscript);
        }
      }

      if (!title || title.length < 2) {
        res.status(400).json({ error: 'Meeting title is required.' });
        return;
      }

      if (!rawTranscript || rawTranscript.length < 20) {
        res.status(400).json({ error: 'Please provide a meeting transcript (at least 20 characters).' });
        return;
      }

      const metadataParticipants = participantsInput
        ? participantsInput
            .split(',')
            .map((n) => n.trim())
            .filter(Boolean)
        : [];

      const metadataSnapshot = JSON.stringify({
        title,
        meeting_date: meetingDate,
        participants: metadataParticipants,
      });

      const insertResult = db
        .prepare(
          `INSERT INTO meetings (user_id, title, description, transcript, source_type, status, meeting_date, metadata_snapshot_json)
           VALUES (?, ?, ?, ?, ?, 'uploaded', ?, ?)`
        )
        .run(req.user!.id, title, description, rawTranscript, sourceType, meetingDate, metadataSnapshot);

      const meetingId = Number(insertResult.lastInsertRowid);

      if (metadataParticipants.length > 0) {
        const insertParticipant = db.prepare(
          `INSERT INTO participants (meeting_id, name, responsibilities) VALUES (?, ?, '')`
        );
        for (const name of metadataParticipants) {
          insertParticipant.run(meetingId, name);
        }
      }

      const meetingRow = db.prepare(`SELECT * FROM meetings WHERE id = ?`).get(meetingId) as Record<string, unknown>;
      res.status(201).json({ meeting: hydrateMeeting(meetingRow) });
    } catch (err) {
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Failed to save meeting transcript.' });
    }
  }
);

app.post('/api/ai/analyze', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      meeting_id: z.number().int().positive(),
      engine: z.enum(['auto', 'groq', 'gemini']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid meeting_id is required.' });
      return;
    }

    const meetingRow = db
      .prepare(`SELECT * FROM meetings WHERE id = ? AND user_id = ?`)
      .get(parsed.data.meeting_id, req.user!.id) as Record<string, unknown> | undefined;

    if (!meetingRow) {
      res.status(404).json({ error: 'Meeting not found.' });
      return;
    }

    const existingParticipants = db
      .prepare(`SELECT name FROM participants WHERE meeting_id = ?`)
      .all(parsed.data.meeting_id) as Array<{ name: string }>;

    const rawSnapshot = safeJsonParse<{
      title?: string;
      meeting_date?: string;
      participants?: string[];
    }>(meetingRow.metadata_snapshot_json as string, {});

    const metaSnapshot = {
      title: rawSnapshot.title?.trim() || String(meetingRow.title),
      meeting_date: rawSnapshot.meeting_date?.trim() || String(meetingRow.meeting_date),
      participants:
        Array.isArray(rawSnapshot.participants)
          ? rawSnapshot.participants
          : existingParticipants.map((p) => p.name),
    };

    const { result, modelName } = await runMeetingIntelligence({
      title: metaSnapshot.title,
      meetingDate: metaSnapshot.meeting_date,
      participantsHint: metaSnapshot.participants.join(', '),
      description: String(meetingRow.description ?? ''),
      transcript: String(meetingRow.transcript),
      preferredEngine: parsed.data.engine ?? 'auto',
    });

    const reconciledIssues = buildReconciledIssues(
      {
        title: metaSnapshot.title,
        meetingDate: metaSnapshot.meeting_date,
        participants: metaSnapshot.participants,
      },
      result
    );

    const hasParticipantConflict = reconciledIssues.some((issue) => issue.field === 'participants');
    const needsReview = result.requires_review || reconciledIssues.length > 0;

    const tx = db.transaction(() => {
      // Never silently overwrite conflicting title, meeting_date, or metadata participants before approval
      db.prepare(
        `UPDATE meetings
         SET summary = ?,
             key_topics_json = ?,
             highlights_json = ?,
             discussions_json = ?,
             follow_up_json = ?,
             missing_warnings_json = ?,
             issues_json = ?,
             metadata_snapshot_json = ?,
             requires_review = ?,
             reviewed_approved = 0,
             ai_model = ?,
             status = 'analyzed'
         WHERE id = ? AND user_id = ?`
      ).run(
        result.summary,
        JSON.stringify(result.key_topics),
        JSON.stringify(result.key_highlights),
        JSON.stringify(result.important_discussions),
        JSON.stringify(result.follow_up),
        JSON.stringify(result.missing_info_warnings),
        JSON.stringify(reconciledIssues),
        JSON.stringify(metaSnapshot),
        needsReview ? 1 : 0,
        modelName,
        parsed.data.meeting_id,
        req.user!.id
      );

      db.prepare(`DELETE FROM decisions WHERE meeting_id = ?`).run(parsed.data.meeting_id);
      const insertDecision = db.prepare(
        `INSERT INTO decisions (meeting_id, description, rationale, approved) VALUES (?, ?, ?, 1)`
      );
      for (const dec of result.decisions) {
        insertDecision.run(parsed.data.meeting_id, dec.description, dec.rationale ?? null);
      }

      db.prepare(`DELETE FROM action_items WHERE meeting_id = ?`).run(parsed.data.meeting_id);
      const insertTask = db.prepare(
        `INSERT INTO action_items (meeting_id, task, owner, deadline, priority, status, confidence, approved)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      );
      for (const item of result.action_items) {
        insertTask.run(
          parsed.data.meeting_id,
          item.task,
          item.owner,
          item.deadline,
          item.priority,
          item.status ?? 'Pending',
          item.confidence
        );
      }

      // Only auto-populate participants when no metadata participants conflicted; otherwise preserve user metadata until approval
      if (!hasParticipantConflict) {
        const participantRows: Array<{ name: string; responsibilities: string }> = [];
        const seen = new Set<string>();
        for (const pd of result.participant_details) {
          const key = pd.name.trim().toLowerCase();
          if (key && !seen.has(key)) {
            seen.add(key);
            participantRows.push({ name: pd.name.trim(), responsibilities: pd.responsibilities });
          }
        }
        for (const pName of [...metaSnapshot.participants, ...result.participants]) {
          const key = pName.trim().toLowerCase();
          if (key && !seen.has(key)) {
            seen.add(key);
            participantRows.push({ name: pName.trim(), responsibilities: '' });
          }
        }

        db.prepare(`DELETE FROM participants WHERE meeting_id = ?`).run(parsed.data.meeting_id);
        const insertParticipant = db.prepare(
          `INSERT INTO participants (meeting_id, name, responsibilities) VALUES (?, ?, ?)`
        );
        for (const p of participantRows) {
          insertParticipant.run(parsed.data.meeting_id, p.name, p.responsibilities);
        }
      }
    });

    tx();

    const updated = db.prepare(`SELECT * FROM meetings WHERE id = ?`).get(parsed.data.meeting_id) as Record<
      string,
      unknown
    >;
    res.json({ meeting: hydrateMeeting(updated) });
  } catch (err) {
    if (err instanceof AiServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    console.error('AI analysis error:', err);
    const message = err instanceof Error ? err.message : 'AI analysis failed.';
    res.status(500).json({ error: message });
  }
});

// Human-in-the-loop review & confirmation
const ReviewIssueSchema = z.object({
  id: z.string().min(1),
  field: IssueFieldSchema,
  issue_description: z.string().min(1),
  metadata_value: z.string().nullable(),
  transcript_value: z.string().nullable(),
  recommended_resolution: z.string().min(1),
  selected_source: z.enum(['metadata', 'transcript', 'custom']).nullable(),
  resolved_value: z.string().nullable(),
  approval_status: z.enum(['pending', 'approved', 'rejected']),
});

const ReviewSchema = z.object({
  meeting_id: z.number().int().positive(),
  title: z.string().trim().min(1),
  meeting_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid YYYY-MM-DD meeting date is required')
    .optional(),
  participants: z.array(z.string().trim().min(1)).optional(),
  summary: z.string().trim().min(1),
  decisions: z.array(
    z.object({
      id: z.number().int().optional(),
      description: z.string().trim().min(1),
      rationale: z.string().nullable().optional(),
      approved: z.number().int().min(-1).max(1),
    })
  ),
  action_items: z.array(
    z.object({
      id: z.number().int().optional(),
      task: z.string().trim().min(1),
      owner: z.string().nullable().optional(),
      deadline: z.string().nullable().optional(),
      priority: z.enum(['High', 'Medium', 'Low']),
      status: z.enum(['Pending', 'Completed']).default('Pending'),
      confidence: z.number().min(0).max(1).default(1),
      approved: z.number().int().min(-1).max(1),
    })
  ),
  follow_up: z
    .object({
      required: z.boolean(),
      meeting_title: z.string().nullable(),
      date: z.string().nullable(),
      time: z.string().nullable(),
      unresolved_topics: z.array(z.string()).default([]),
    })
    .optional(),
  issues: z.array(ReviewIssueSchema).optional(),
});

app.post('/api/ai/review', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const parsed = ReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review payload.' });
      return;
    }

    const meetingRow = db
      .prepare(`SELECT * FROM meetings WHERE id = ? AND user_id = ?`)
      .get(parsed.data.meeting_id, req.user!.id) as Record<string, unknown> | undefined;

    if (!meetingRow) {
      res.status(404).json({ error: 'Meeting not found.' });
      return;
    }

    const submittedIssues = parsed.data.issues ?? safeJsonParse<ReconciledIssue[]>(meetingRow.issues_json as string, []);
    const pendingIssues = submittedIssues.filter((issue) => issue.approval_status === 'pending');
    if (pendingIssues.length > 0) {
      res.status(400).json({
        error: `Please resolve and approve or dismiss all ${pendingIssues.length} flagged conflict/missing-info issue(s) before finalizing approval.`,
      });
      return;
    }

    const existingParticipants = db
      .prepare(`SELECT name, responsibilities FROM participants WHERE meeting_id = ?`)
      .all(parsed.data.meeting_id) as Array<{ name: string; responsibilities: string }>;

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE meetings
         SET title = ?,
             meeting_date = COALESCE(?, meeting_date),
             summary = ?,
             follow_up_json = COALESCE(?, follow_up_json),
             issues_json = ?,
             requires_review = 0,
             reviewed_approved = 1,
             status = 'approved'
         WHERE id = ? AND user_id = ?`
      ).run(
        parsed.data.title,
        parsed.data.meeting_date ?? null,
        parsed.data.summary,
        parsed.data.follow_up ? JSON.stringify(parsed.data.follow_up) : null,
        JSON.stringify(submittedIssues),
        parsed.data.meeting_id,
        req.user!.id
      );

      if (parsed.data.participants) {
        const respLookup = new Map(
          existingParticipants.map((p) => [p.name.trim().toLowerCase(), p.responsibilities])
        );
        const deduped = Array.from(
          new Map(
            parsed.data.participants
              .map((n) => n.trim())
              .filter(Boolean)
              .map((n) => [n.toLowerCase(), n])
          ).values()
        );
        db.prepare(`DELETE FROM participants WHERE meeting_id = ?`).run(parsed.data.meeting_id);
        const insertPart = db.prepare(
          `INSERT INTO participants (meeting_id, name, responsibilities) VALUES (?, ?, ?)`
        );
        for (const name of deduped) {
          insertPart.run(parsed.data.meeting_id, name, respLookup.get(name.toLowerCase()) ?? '');
        }
      }

      db.prepare(`DELETE FROM decisions WHERE meeting_id = ?`).run(parsed.data.meeting_id);
      const insertDec = db.prepare(
        `INSERT INTO decisions (meeting_id, description, rationale, approved) VALUES (?, ?, ?, ?)`
      );
      for (const dec of parsed.data.decisions) {
        if (dec.approved !== -1) {
          insertDec.run(parsed.data.meeting_id, dec.description, dec.rationale ?? null, dec.approved);
        }
      }

      db.prepare(`DELETE FROM action_items WHERE meeting_id = ?`).run(parsed.data.meeting_id);
      const insertTask = db.prepare(
        `INSERT INTO action_items (meeting_id, task, owner, deadline, priority, status, confidence, approved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of parsed.data.action_items) {
        if (item.approved !== -1) {
          insertTask.run(
            parsed.data.meeting_id,
            item.task,
            item.owner?.trim() ? item.owner.trim() : null,
            item.deadline?.trim() ? item.deadline.trim() : null,
            item.priority,
            item.status,
            item.confidence,
            item.approved
          );
        }
      }
    });

    tx();

    const updated = db.prepare(`SELECT * FROM meetings WHERE id = ?`).get(parsed.data.meeting_id) as Record<
      string,
      unknown
    >;
    res.json({ meeting: hydrateMeeting(updated) });
  } catch (err) {
    console.error('Review save error:', err);
    res.status(500).json({ error: 'Failed to save reviewed workflow.' });
  }
});

app.get('/api/meetings', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const rows = db
      .prepare(`SELECT * FROM meetings WHERE user_id = ? ORDER BY meeting_date DESC, id DESC`)
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const meetings = rows.map(hydrateMeeting);
    res.json({ meetings });
  } catch (err) {
    console.error('List meetings error:', err);
    res.status(500).json({ error: 'Failed to load meetings.' });
  }
});

app.get('/api/meetings/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid meeting ID.' });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM meetings WHERE id = ? AND user_id = ?`)
    .get(id, req.user!.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Meeting not found.' });
    return;
  }

  res.json({ meeting: hydrateMeeting(row) });
});

app.delete('/api/meetings/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid meeting ID.' });
    return;
  }

  const result = db.prepare(`DELETE FROM meetings WHERE id = ? AND user_id = ?`).run(id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Meeting not found.' });
    return;
  }

  res.json({ success: true });
});

// ================= TASKS / ACTION ITEMS ROUTES =================

app.get('/api/tasks', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const priority = String(req.query.priority ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const owner = String(req.query.owner ?? '').trim().toLowerCase();

    const rows = db
      .prepare(
        `SELECT a.*, m.title AS meeting_title, m.meeting_date, m.reviewed_approved
         FROM action_items a
         JOIN meetings m ON m.id = a.meeting_id
         WHERE m.user_id = ? AND a.approved != -1
         ORDER BY CASE WHEN a.status = 'Pending' THEN 0 ELSE 1 END,
                  CASE WHEN a.deadline IS NULL THEN 1 ELSE 0 END,
                  a.deadline ASC,
                  a.id DESC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const filtered = rows.filter((r) => {
      if (search) {
        const hay = `${r.task} ${r.owner ?? ''} ${r.meeting_title}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      if (priority && priority !== 'All' && r.priority !== priority) return false;
      if (status && status !== 'All' && r.status !== status) return false;
      if (owner && owner !== 'all') {
        const rowOwner = String(r.owner ?? 'unassigned').toLowerCase();
        if (rowOwner !== owner) return false;
      }
      return true;
    });

    res.json({ tasks: filtered });
  } catch (err) {
    console.error('List tasks error:', err);
    res.status(500).json({ error: 'Failed to load action items.' });
  }
});

app.put('/api/tasks/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }

  const schema = z.object({
    task: z.string().trim().min(1).optional(),
    owner: z.string().nullable().optional(),
    deadline: z.string().nullable().optional(),
    priority: z.enum(['High', 'Medium', 'Low']).optional(),
    status: z.enum(['Pending', 'Completed']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task update data.' });
    return;
  }

  const existing = db
    .prepare(
      `SELECT a.* FROM action_items a
       JOIN meetings m ON m.id = a.meeting_id
       WHERE a.id = ? AND m.user_id = ?`
    )
    .get(id, req.user!.id) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Action item not found.' });
    return;
  }

  const nextTask = parsed.data.task ?? String(existing.task);
  const nextOwner = parsed.data.owner !== undefined ? (parsed.data.owner?.trim() || null) : (existing.owner as string | null);
  const nextDeadline =
    parsed.data.deadline !== undefined ? (parsed.data.deadline?.trim() || null) : (existing.deadline as string | null);
  const nextPriority = parsed.data.priority ?? String(existing.priority);
  const nextStatus = parsed.data.status ?? String(existing.status);

  db.prepare(
    `UPDATE action_items SET task = ?, owner = ?, deadline = ?, priority = ?, status = ? WHERE id = ?`
  ).run(nextTask, nextOwner, nextDeadline, nextPriority, nextStatus, id);

  const updated = db
    .prepare(
      `SELECT a.*, m.title AS meeting_title, m.meeting_date, m.reviewed_approved
       FROM action_items a JOIN meetings m ON m.id = a.meeting_id WHERE a.id = ?`
    )
    .get(id);

  res.json({ task: updated });
});

app.delete('/api/tasks/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }

  const result = db
    .prepare(
      `DELETE FROM action_items
       WHERE id = ? AND meeting_id IN (SELECT id FROM meetings WHERE user_id = ?)`
    )
    .run(id, req.user!.id);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Action item not found.' });
    return;
  }

  res.json({ success: true });
});

// ================= EMAIL RECAP AUTOMATION (GMAIL API) =================

app.post('/api/email/preview', requireAuth, (req: AuthRequest, res: Response) => {
  const schema = z.object({ meeting_id: z.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid meeting_id is required.' });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM meetings WHERE id = ? AND user_id = ?`)
    .get(parsed.data.meeting_id, req.user!.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Meeting not found.' });
    return;
  }

  const meeting = hydrateMeeting(row);
  const approvedDecisions = meeting.decisions.filter((d: any) => d.approved === 1);
  const approvedTasks = meeting.action_items.filter((t: any) => t.approved === 1);

  const subject = `Meeting Recap: ${meeting.title} (${meeting.meeting_date})`;

  const lines: string[] = [
    `Hi team,`,
    ``,
    `Here is the verified recap from "${meeting.title}" held on ${meeting.meeting_date}.`,
    ``,
    `SUMMARY`,
    meeting.summary || 'No summary generated.',
    ``,
    `KEY DECISIONS`,
    ...(approvedDecisions.length > 0
      ? approvedDecisions.map(
          (d: any, i: number) => `${i + 1}. ${d.description}${d.rationale ? ` (Reason: ${d.rationale})` : ''}`
        )
      : ['No formal decisions recorded.']),
    ``,
    `ACTION ITEMS`,
    ...(approvedTasks.length > 0
      ? approvedTasks.map(
          (t: any, i: number) =>
            `${i + 1}. [${t.priority}] ${t.task} — Owner: ${t.owner || 'Unassigned'} | Deadline: ${t.deadline || 'TBD'}`
        )
      : ['No action items assigned.']),
  ];

  if (meeting.follow_up?.required) {
    lines.push(
      ``,
      `NEXT FOLLOW-UP`,
      `Topic: ${meeting.follow_up.meeting_title || 'Follow-up Review'}`,
      `Proposed Schedule: ${meeting.follow_up.date || 'Date TBD'} ${meeting.follow_up.time || ''}`.trim()
    );
  }

  lines.push(``, `Best regards,`, `${req.user!.name}`, `Sent via MeetMind`);

  res.json({
    preview: {
      meeting_id: meeting.id,
      reviewed_approved: meeting.reviewed_approved,
      subject,
      body: lines.join('\n'),
    },
  });
});

app.post('/api/email/send', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const googleAccessToken = req.headers['x-google-access-token'];
    if (!googleAccessToken || typeof googleAccessToken !== 'string') {
      res.status(401).json({
        error: 'Please connect your Google Workspace account (Gmail) before sending recap emails.',
      });
      return;
    }

    const schema = z.object({
      meeting_id: z.number().int().positive(),
      recipients: z.array(z.string().trim().email('Invalid recipient email address')).min(1, 'At least one recipient is required'),
      subject: z.string().trim().min(1).max(300),
      body: z.string().trim().min(1).max(20000),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email parameters.' });
      return;
    }

    const meetingRow = db
      .prepare(`SELECT id, reviewed_approved FROM meetings WHERE id = ? AND user_id = ?`)
      .get(parsed.data.meeting_id, req.user!.id) as { id: number; reviewed_approved: number } | undefined;

    if (!meetingRow) {
      res.status(404).json({ error: 'Meeting not found.' });
      return;
    }

    if (meetingRow.reviewed_approved !== 1) {
      res.status(403).json({
        error: 'Human-in-the-Loop approval required: Please review and approve this meeting on the AI Review page before sending recaps.',
      });
      return;
    }

    // Prevent CRLF header injection and wrap UTF-8 body cleanly as base64 per RFC 2822
    const safeRecipients = parsed.data.recipients.map((r) => r.replace(/[\r\n]/g, '')).join(', ');
    const safeSubject = parsed.data.subject.replace(/[\r\n]/g, ' ');
    const encodedSubject = `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`;
    const bodyBase64 = Buffer.from(parsed.data.body.replace(/\r?\n/g, '\r\n'), 'utf8')
      .toString('base64')
      .replace(/(.{76})/g, '$1\r\n');

    const rawMessage = [
      `To: ${safeRecipients}`,
      `Subject: ${encodedSubject}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset="UTF-8"`,
      `Content-Transfer-Encoding: base64`,
      ``,
      bodyBase64,
    ].join('\r\n');

    const base64UrlRaw = Buffer.from(rawMessage, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${googleAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: base64UrlRaw }),
    });

    const gmailJson =
      (await safeParseResponseJson<{
        id?: string;
        error?: {
          code?: number;
          message?: string;
          status?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      }>(gmailRes)) ?? {};

    if (!gmailRes.ok) {
      const reason = gmailJson.error?.errors?.[0]?.reason || gmailJson.error?.status || '';
      let friendlyError =
        gmailJson.error?.message || 'Gmail API failed to send message. Reconnect Google Workspace and try again.';
      if (
        gmailRes.status === 403 &&
        /insufficient|permission|scope/i.test(`${reason} ${friendlyError}`)
      ) {
        friendlyError =
          'Your Google login does not have Gmail send permission yet. Click "Sign in with Google" above and approve the Gmail permission checkbox.';
      } else if (gmailRes.status === 401) {
        friendlyError =
          'Your Google Workspace session expired. Click "Sign in with Google" above to reconnect Gmail.';
      }

      db.prepare(
        `INSERT INTO email_recaps (meeting_id, user_id, recipients_json, subject, body, status, error_message)
         VALUES (?, ?, ?, ?, ?, 'failed', ?)`
      ).run(
        parsed.data.meeting_id,
        req.user!.id,
        JSON.stringify(parsed.data.recipients),
        safeSubject,
        parsed.data.body,
        friendlyError
      );

      res.status(gmailRes.status).json({
        error: friendlyError,
        gmail_status: gmailRes.status,
        gmail_reason: reason || undefined,
      });
      return;
    }

    const insertLog = db
      .prepare(
        `INSERT INTO email_recaps (meeting_id, user_id, recipients_json, subject, body, status, gmail_message_id)
         VALUES (?, ?, ?, ?, ?, 'sent', ?)`
      )
      .run(
        parsed.data.meeting_id,
        req.user!.id,
        JSON.stringify(parsed.data.recipients),
        safeSubject,
        parsed.data.body,
        gmailJson.id ?? null
      );

    res.status(201).json({
      success: true,
      gmail_message_id: gmailJson.id,
      email_recap_id: Number(insertLog.lastInsertRowid),
    });
  } catch (err) {
    console.error('Send email error:', err);
    res.status(500).json({ error: 'Failed to send meeting recap email.' });
  }
});

app.get('/api/email/history', requireAuth, (req: AuthRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT e.*, m.title AS meeting_title
       FROM email_recaps e
       JOIN meetings m ON m.id = e.meeting_id
       WHERE e.user_id = ?
       ORDER BY e.id DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    history: rows.map((r) => ({
      ...r,
      recipients: safeJsonParse<string[]>(r.recipients_json as string, []),
    })),
  });
});

// ================= GOOGLE CALENDAR ROUTES =================

app.get('/api/calendar/events', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const localEvents = db
      .prepare(
        `SELECT c.*, m.title AS source_meeting_title
         FROM calendar_events c
         LEFT JOIN meetings m ON m.id = c.meeting_id
         WHERE c.user_id = ?
         ORDER BY c.event_date ASC, c.event_time ASC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const googleAccessToken = req.headers['x-google-access-token'];
    let googleUpcoming: Array<Record<string, unknown>> = [];
    let googleSyncError: string | null = null;

    if (googleAccessToken && typeof googleAccessToken === 'string') {
      try {
        const timeMin = new Date().toISOString();
        const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
        url.searchParams.set('timeMin', timeMin);
        url.searchParams.set('singleEvents', 'true');
        url.searchParams.set('orderBy', 'startTime');
        url.searchParams.set('maxResults', '15');

        const calRes = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${googleAccessToken}` },
        });
        if (calRes.ok) {
          const data = await safeParseResponseJson<{ items?: Array<Record<string, unknown>> }>(calRes);
          googleUpcoming = data?.items ?? [];
        } else {
          googleSyncError = 'Google Calendar authorization expired. Reconnect Google Workspace.';
        }
      } catch {
        googleSyncError = 'Unable to reach Google Calendar API.';
      }
    }

    res.json({
      events: localEvents.map((ev) => ({
        ...ev,
        attendees: safeJsonParse<string[]>(ev.attendees_json as string, []),
      })),
      google_events: googleUpcoming,
      google_sync_error: googleSyncError,
    });
  } catch (err) {
    console.error('Calendar list error:', err);
    res.status(500).json({ error: 'Failed to load calendar events.' });
  }
});

app.post('/api/calendar/events', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const googleAccessToken = req.headers['x-google-access-token'];

    const schema = z.object({
      meeting_id: z.number().int().positive().nullable().optional(),
      title: z.string().trim().min(2, 'Event title is required').max(200),
      event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid YYYY-MM-DD date is required'),
      event_time: z.string().regex(/^\d{2}:\d{2}$/, 'Valid HH:MM time is required'),
      duration_minutes: z.number().int().min(15).max(240).default(30),
      description: z.string().trim().max(4000).default(''),
      attendees: z.array(z.string().trim().email('Invalid attendee email')).default([]),
      sync_to_google: z.boolean().default(true),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid calendar event payload.' });
      return;
    }

    if (parsed.data.meeting_id) {
      const mRow = db
        .prepare(`SELECT id, reviewed_approved FROM meetings WHERE id = ? AND user_id = ?`)
        .get(parsed.data.meeting_id, req.user!.id) as { id: number; reviewed_approved: number } | undefined;

      if (!mRow) {
        res.status(404).json({ error: 'Associated meeting not found.' });
        return;
      }
      if (mRow.reviewed_approved !== 1) {
        res.status(403).json({
          error: 'Please complete Human-in-the-Loop AI Review for this meeting before scheduling follow-up events.',
        });
        return;
      }
    }

    let googleEventId: string | null = null;
    let htmlLink: string | null = null;

    if (parsed.data.sync_to_google) {
      if (!googleAccessToken || typeof googleAccessToken !== 'string') {
        res.status(401).json({
          error: 'Please connect Google Workspace (Calendar) first to schedule an event on Google Calendar.',
        });
        return;
      }

      const startIso = new Date(`${parsed.data.event_date}T${parsed.data.event_time}:00`);
      if (Number.isNaN(startIso.getTime())) {
        res.status(400).json({ error: 'Invalid date or time format.' });
        return;
      }
      const endIso = new Date(startIso.getTime() + parsed.data.duration_minutes * 60 * 1000);

      const calRes = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${googleAccessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          summary: parsed.data.title,
          description: parsed.data.description,
          start: { dateTime: startIso.toISOString() },
          end: { dateTime: endIso.toISOString() },
          attendees: parsed.data.attendees.map((email) => ({ email })),
        }),
      });

      const calJson =
        (await safeParseResponseJson<{
          id?: string;
          htmlLink?: string;
          error?: { message?: string };
        }>(calRes)) ?? {};

      if (!calRes.ok) {
        res.status(calRes.status).json({
          error: calJson.error?.message || 'Google Calendar API rejected the event creation request.',
        });
        return;
      }

      googleEventId = calJson.id ?? null;
      htmlLink = calJson.htmlLink ?? null;
    }

    const insert = db
      .prepare(
        `INSERT INTO calendar_events
         (meeting_id, user_id, title, event_date, event_time, duration_minutes, description, attendees_json, google_event_id, html_link)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        parsed.data.meeting_id ?? null,
        req.user!.id,
        parsed.data.title,
        parsed.data.event_date,
        parsed.data.event_time,
        parsed.data.duration_minutes,
        parsed.data.description,
        JSON.stringify(parsed.data.attendees),
        googleEventId,
        htmlLink
      );

    const created = db.prepare(`SELECT * FROM calendar_events WHERE id = ?`).get(Number(insert.lastInsertRowid)) as Record<
      string,
      unknown
    >;

    res.status(201).json({
      event: {
        ...created,
        attendees: parsed.data.attendees,
      },
    });
  } catch (err) {
    console.error('Create calendar event error:', err);
    res.status(500).json({ error: 'Failed to create calendar event.' });
  }
});

app.delete('/api/calendar/events/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid event ID.' });
    return;
  }

  const result = db.prepare(`DELETE FROM calendar_events WHERE id = ? AND user_id = ?`).run(id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  res.json({ success: true });
});

// ================= INTEGRATIONS STATUS =================

app.get('/api/integrations', requireAuth, (req: AuthRequest, res: Response) => {
  const rows = db.prepare(`SELECT provider, account_email, connection_status, updated_at FROM integrations WHERE user_id = ?`).all(req.user!.id);
  res.json({
    integrations: rows,
    ai_engines: {
      groq_configured: Boolean(process.env.GROQ_API_KEY?.trim()),
      gemini_configured: Boolean(
        process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    },
  });
});

app.post('/api/integrations/google-status', requireAuth, (req: AuthRequest, res: Response) => {
  const schema = z.object({
    account_email: z.string().email().nullable(),
    connection_status: z.enum(['connected', 'disconnected']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid integration status payload.' });
    return;
  }

  db.prepare(
    `INSERT INTO integrations (user_id, provider, account_email, connection_status, updated_at)
     VALUES (?, 'google_workspace', ?, ?, datetime('now'))
     ON CONFLICT(user_id, provider) DO UPDATE SET account_email = excluded.account_email, connection_status = excluded.connection_status, updated_at = datetime('now')`
  ).run(req.user!.id, parsed.data.account_email, parsed.data.connection_status);

  res.json({ success: true });
});

app.post('/api/integrations/verify-google-token', requireAuth, async (req: AuthRequest, res: Response) => {
  const googleAccessToken = req.headers['x-google-access-token'];
  if (!googleAccessToken || typeof googleAccessToken !== 'string') {
    res.json({ valid: false, has_gmail_send: false, has_calendar_events: false, scopes: [] });
    return;
  }
  const info = await inspectGoogleTokenScopes(googleAccessToken);
  res.json({
    valid: info.scopes.length > 0,
    has_gmail_send: info.hasGmailSend,
    has_calendar_events: info.hasCalendarEvents,
    scopes: info.scopes,
  });
});

// ================= ANALYTICS & DASHBOARD =================

app.get('/api/analytics/dashboard', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    const meetingCounts = db
      .prepare(
        `SELECT
           COUNT(*) AS total_meetings,
           SUM(CASE WHEN status IN ('analyzed', 'approved') THEN 1 ELSE 0 END) AS processed_meetings
         FROM meetings WHERE user_id = ?`
      )
      .get(userId) as { total_meetings: number; processed_meetings: number | null };

    const taskCounts = db
      .prepare(
        `SELECT
           COUNT(*) AS total_tasks,
           SUM(CASE WHEN a.status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
           SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks
         FROM action_items a
         JOIN meetings m ON m.id = a.meeting_id
         WHERE m.user_id = ? AND a.approved != -1`
      )
      .get(userId) as { total_tasks: number; pending_tasks: number | null; completed_tasks: number | null };

    const todayStr = new Date().toISOString().slice(0, 10);
    const upcomingCountRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM calendar_events WHERE user_id = ? AND event_date >= ?`)
      .get(userId, todayStr) as { cnt: number };

    // Meetings per week (actual DB grouping by week start / strftime %Y-W%W)
    const meetingsPerWeek = db
      .prepare(
        `SELECT strftime('%Y-W%W', meeting_date) AS week, COUNT(*) AS meetings
         FROM meetings
         WHERE user_id = ?
         GROUP BY week
         ORDER BY week ASC
         LIMIT 12`
      )
      .all(userId) as Array<{ week: string; meetings: number }>;

    // Meeting activity trend by meeting_date (meetings + action items created per date)
    const activityTrend = db
      .prepare(
        `SELECT
           m.meeting_date AS date,
           COUNT(DISTINCT m.id) AS meetings,
           COUNT(a.id) AS action_items
         FROM meetings m
         LEFT JOIN action_items a ON a.meeting_id = m.id AND a.approved != -1
         WHERE m.user_id = ?
         GROUP BY m.meeting_date
         ORDER BY m.meeting_date ASC
         LIMIT 14`
      )
      .all(userId) as Array<{ date: string; meetings: number; action_items: number }>;

    // Task distribution by priority
    const priorityRows = db
      .prepare(
        `SELECT a.priority, COUNT(*) AS count
         FROM action_items a
         JOIN meetings m ON m.id = a.meeting_id
         WHERE m.user_id = ? AND a.approved != -1
         GROUP BY a.priority`
      )
      .all(userId) as Array<{ priority: string; count: number }>;

    const priorityMap = new Map(priorityRows.map((r) => [r.priority, r.count]));
    const priorityDistribution = [
      { priority: 'High', count: priorityMap.get('High') ?? 0 },
      { priority: 'Medium', count: priorityMap.get('Medium') ?? 0 },
      { priority: 'Low', count: priorityMap.get('Low') ?? 0 },
    ];

    // Team productivity by owner
    const teamProductivity = db
      .prepare(
        `SELECT
           COALESCE(NULLIF(TRIM(a.owner), ''), 'Unassigned') AS owner,
           SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN a.status = 'Pending' THEN 1 ELSE 0 END) AS pending
         FROM action_items a
         JOIN meetings m ON m.id = a.meeting_id
         WHERE m.user_id = ? AND a.approved != -1
         GROUP BY COALESCE(NULLIF(TRIM(a.owner), ''), 'Unassigned')
         ORDER BY COUNT(*) DESC
         LIMIT 8`
      )
      .all(userId) as Array<{ owner: string; completed: number; pending: number }>;

    const recentMeetingsRaw = db
      .prepare(`SELECT * FROM meetings WHERE user_id = ? ORDER BY meeting_date DESC, id DESC LIMIT 5`)
      .all(userId) as Array<Record<string, unknown>>;

    const pendingActionItems = db
      .prepare(
        `SELECT a.*, m.title AS meeting_title
         FROM action_items a
         JOIN meetings m ON m.id = a.meeting_id
         WHERE m.user_id = ? AND a.status = 'Pending' AND a.approved != -1
         ORDER BY CASE WHEN a.deadline IS NULL THEN 1 ELSE 0 END, a.deadline ASC, a.id DESC
         LIMIT 6`
      )
      .all(userId);

    const upcomingFollowUpsRaw = db
      .prepare(
        `SELECT c.*, m.title AS source_meeting_title
         FROM calendar_events c
         LEFT JOIN meetings m ON m.id = c.meeting_id
         WHERE c.user_id = ? AND c.event_date >= ?
         ORDER BY c.event_date ASC, c.event_time ASC
         LIMIT 5`
      )
      .all(userId, todayStr) as Array<Record<string, unknown>>;

    res.json({
      stats: {
        total_meetings: meetingCounts?.total_meetings ?? 0,
        meetings_processed: meetingCounts?.processed_meetings ?? 0,
        total_action_items: taskCounts?.total_tasks ?? 0,
        pending_tasks: taskCounts?.pending_tasks ?? 0,
        completed_tasks: taskCounts?.completed_tasks ?? 0,
        upcoming_meetings: upcomingCountRow?.cnt ?? 0,
      },
      charts: {
        meetings_per_week: meetingsPerWeek,
        activity_trend: activityTrend,
        priority_distribution: priorityDistribution,
        task_completion: [
          { name: 'Completed', value: taskCounts?.completed_tasks ?? 0 },
          { name: 'Pending', value: taskCounts?.pending_tasks ?? 0 },
        ],
        team_productivity: teamProductivity,
      },
      recent_meetings: recentMeetingsRaw.map(hydrateMeeting),
      pending_action_items: pendingActionItems,
      upcoming_follow_ups: upcomingFollowUpsRaw.map((ev) => ({
        ...ev,
        attendees: safeJsonParse<string[]>(ev.attendees_json as string, []),
      })),
    });
  } catch (err) {
    console.error('Analytics error:', err);
    res.status(500).json({ error: 'Failed to compute analytics.' });
  }
});

// Never let unmatched /api routes or Express errors fall through to HTML SPA fallback
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('API middleware error:', err);
  const status =
    typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: number })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
  const message =
    err instanceof SyntaxError
      ? 'Invalid JSON request payload.'
      : err instanceof Error
        ? err.message
        : 'Internal server error.';
  res.status(status).json({ error: message });
});

// ================= VITE / STATIC FRONTEND SERVING =================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MeetMind server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
