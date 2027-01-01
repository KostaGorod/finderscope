CREATE TABLE IF NOT EXISTS favorites (
  owner TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  ids TEXT NOT NULL CHECK (json_valid(ids))
);
