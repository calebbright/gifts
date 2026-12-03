CREATE TABLE IF NOT EXISTS art (
  slot TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  panel TEXT,
  updated_at TEXT NOT NULL,
  updated_by INTEGER NOT NULL
);
