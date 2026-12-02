-- First D1 migration. Applied by the Deploy workflow once the D1 database is bound and the D1_DATABASE repository
-- variable is set. Never edit a migration that has shipped: add 0002_<what>.sql instead.

-- API keys and other settings saved in the admin page. Secret values are AES-GCM encrypted with the SETTINGS_KEY
-- Worker secret before they are written here.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  encrypted INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every admin change, with the staff member's email from the Access token.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  email TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (at);
