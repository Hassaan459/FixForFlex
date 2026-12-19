CREATE TABLE IF NOT EXISTS android_votes (
  id TEXT PRIMARY KEY NOT NULL,
  choice TEXT NOT NULL CHECK (choice IN ('yes', 'no', 'prefer-not-to-say'))
);
