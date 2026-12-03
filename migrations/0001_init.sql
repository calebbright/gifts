CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_admin INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  token_hash TEXT UNIQUE,
  link_created_at TEXT,
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER
);

CREATE TABLE IF NOT EXISTS presents (
  id INTEGER PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  recipient TEXT NOT NULL,
  giver TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  deleted INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  created_by INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY,
  present_id INTEGER NOT NULL,
  number INTEGER NOT NULL,
  action TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  user_name TEXT NOT NULL,
  at TEXT NOT NULL,
  changes TEXT
);

CREATE INDEX IF NOT EXISTS idx_history_present ON history(present_id);
CREATE INDEX IF NOT EXISTS idx_history_at ON history(at);
CREATE INDEX IF NOT EXISTS idx_presents_names ON presents(recipient COLLATE NOCASE, giver COLLATE NOCASE);
