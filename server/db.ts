import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'meetmind.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    auth_provider TEXT NOT NULL DEFAULT 'password',
    avatar_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS meetings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    transcript TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'paste',
    summary TEXT NOT NULL DEFAULT '',
    key_topics_json TEXT NOT NULL DEFAULT '[]',
    highlights_json TEXT NOT NULL DEFAULT '[]',
    discussions_json TEXT NOT NULL DEFAULT '[]',
    follow_up_json TEXT NOT NULL DEFAULT '{}',
    missing_warnings_json TEXT NOT NULL DEFAULT '[]',
    issues_json TEXT NOT NULL DEFAULT '[]',
    metadata_snapshot_json TEXT NOT NULL DEFAULT '{}',
    requires_review INTEGER NOT NULL DEFAULT 1,
    reviewed_approved INTEGER NOT NULL DEFAULT 0,
    ai_model TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'uploaded',
    meeting_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    rationale TEXT,
    approved INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS action_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    task TEXT NOT NULL,
    owner TEXT,
    deadline TEXT,
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Completed')),
    confidence REAL NOT NULL DEFAULT 0.85,
    approved INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS participants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    responsibilities TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS email_recaps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipients_json TEXT NOT NULL DEFAULT '[]',
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'sent',
    gmail_message_id TEXT,
    error_message TEXT,
    sent_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS calendar_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER REFERENCES meetings(id) ON DELETE SET NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    event_date TEXT NOT NULL,
    event_time TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 30,
    description TEXT NOT NULL DEFAULT '',
    attendees_json TEXT NOT NULL DEFAULT '[]',
    google_event_id TEXT,
    html_link TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS integrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    account_email TEXT,
    connection_status TEXT NOT NULL DEFAULT 'disconnected',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, provider)
  );

  CREATE INDEX IF NOT EXISTS idx_meetings_user_id ON meetings(user_id);
  CREATE INDEX IF NOT EXISTS idx_action_items_meeting_id ON action_items(meeting_id);
  CREATE INDEX IF NOT EXISTS idx_decisions_meeting_id ON decisions(meeting_id);
  CREATE INDEX IF NOT EXISTS idx_participants_meeting_id ON participants(meeting_id);
`);

// Safe additive migration for existing SQLite databases
const meetingColumns = db.prepare(`PRAGMA table_info(meetings)`).all() as Array<{ name: string }>;
const colNames = new Set(meetingColumns.map((c) => c.name));
if (!colNames.has('issues_json')) {
  db.exec(`ALTER TABLE meetings ADD COLUMN issues_json TEXT NOT NULL DEFAULT '[]'`);
}
if (!colNames.has('metadata_snapshot_json')) {
  db.exec(`ALTER TABLE meetings ADD COLUMN metadata_snapshot_json TEXT NOT NULL DEFAULT '{}'`);
}

const emailColumns = db.prepare(`PRAGMA table_info(email_recaps)`).all() as Array<{ name: string }>;
const emailColNames = new Set(emailColumns.map((c) => c.name));
if (!emailColNames.has('error_message')) {
  db.exec(`ALTER TABLE email_recaps ADD COLUMN error_message TEXT`);
}

