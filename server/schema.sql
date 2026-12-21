-- Cloudflare D1 ilk kurulum şeması
CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  participant_number INTEGER NOT NULL,
  time_limit INTEGER NOT NULL CHECK (time_limit IN (20, 30)),
  results_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_participants_received_at
  ON participants(received_at);

-- Katılımcı numarası /api/participant-number tarafından atomik olarak artırılır.
CREATE TABLE IF NOT EXISTS participant_sequence (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  next_number INTEGER NOT NULL
);

INSERT OR IGNORE INTO participant_sequence (id, next_number)
SELECT 1, COALESCE(MAX(participant_number), 0) + 1 FROM participants;

CREATE TABLE IF NOT EXISTS participant_allocations (
  participant_number INTEGER PRIMARY KEY,
  allocated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'researcher',
  created_at TEXT NOT NULL
);
