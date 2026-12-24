-- Tables the shipsite auth module writes (lib/shipsite-auth.mjs): created there
-- at request time, declared here so a session row exists before the first
-- sign-in flow and so /api/auth/me reads a table that is always present.
CREATE TABLE IF NOT EXISTS shipsite_auth_attempts (
  state_hash TEXT PRIMARY KEY,
  proof_hash TEXT NOT NULL,
  return_to TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  used_at_ms INTEGER
);

CREATE TABLE IF NOT EXISTS shipsite_auth_identities (
  sub TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shipsites_auth_identities_email ON shipsite_auth_identities(email);

CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  user_email TEXT,
  expires_at TEXT NOT NULL
);
