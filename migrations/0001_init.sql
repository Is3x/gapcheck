-- Gapcheck backend: anonymous, aggregate-only product events (see the README's "no analytics" amendment).
-- No identifiers of any kind are stored: no IP address, no cookie, no user id, and only the day (no time).

CREATE TABLE guesses (
  question_id TEXT NOT NULL,
  value       REAL NOT NULL,
  day         TEXT NOT NULL            -- YYYY-MM-DD (UTC)
);
CREATE INDEX guesses_by_question ON guesses (question_id);

CREATE TABLE reactions (
  question_id TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('surprised', 'expected', 'doubt')),
  day         TEXT NOT NULL
);
CREATE INDEX reactions_by_question ON reactions (question_id);

-- Viral takes Ask Gapcheck couldn't answer, sent only when the person taps "Request this".
CREATE TABLE requests (
  text TEXT NOT NULL,
  day  TEXT NOT NULL
);
