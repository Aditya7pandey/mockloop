-- Accounts, login sessions and interviews.

CREATE TABLE users (
  id            uuid PRIMARY KEY,
  email         text NOT NULL,
  password_hash text NOT NULL,
  name          text NOT NULL,
  headline      text NOT NULL DEFAULT '',
  target_role   text,
  level         text,
  resume        jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Emails are stored lowercased; the index also guards against case-only duplicates.
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

-- Only a SHA-256 of the cookie token is stored.
CREATE TABLE auth_sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  user_agent text
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);
CREATE INDEX auth_sessions_expires_idx ON auth_sessions (expires_at);

-- One row per interview loop. The full state machine (rounds, transcript, report) lives in
-- `data`; the other columns are copies used for listing and statistics.
CREATE TABLE interviews (
  id             uuid PRIMARY KEY,
  user_id        uuid REFERENCES users (id) ON DELETE CASCADE,
  role_id        text NOT NULL,
  role_title     text NOT NULL,
  level          text NOT NULL,
  status         text NOT NULL,
  overall        double precision,
  recommendation text,
  data           jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX interviews_user_created_idx ON interviews (user_id, created_at DESC);
