-- Flash Memory volumes (fixed 256 KB safe capacity per enabled session)
CREATE TABLE IF NOT EXISTS flash_volumes (
  session_id TEXT PRIMARY KEY,
  capacity_bytes INTEGER NOT NULL DEFAULT 262144,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Stored .BAS files inside each session's Flash volume
CREATE TABLE IF NOT EXISTS flash_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  content TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(session_id, filename)
);

CREATE INDEX IF NOT EXISTS idx_flash_files_session
  ON flash_files(session_id);
