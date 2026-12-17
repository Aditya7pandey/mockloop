-- Replace legacy opaque session rows with refresh-token families.
-- Existing sessions cannot be upgraded because only their token hashes were stored;
-- users will need to sign in again after this migration.
DROP TABLE IF EXISTS auth_sessions;

CREATE TABLE refresh_tokens (
  token_hash       text PRIMARY KEY,
  family_id        uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  revoked_at       timestamptz,
  replaced_by_hash text,
  user_agent       text
);

CREATE INDEX refresh_tokens_family_active_idx ON refresh_tokens (family_id, revoked_at, expires_at);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_expires_idx ON refresh_tokens (expires_at);
