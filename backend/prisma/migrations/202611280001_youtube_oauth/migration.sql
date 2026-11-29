CREATE TABLE youtube_connections (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    channel_id varchar(64) NOT NULL UNIQUE,
    channel_title varchar(255) NOT NULL,
    channel_thumbnail_url text,
    refresh_token_encrypted text NOT NULL,
    granted_scopes text NOT NULL,
    connected_at timestamptz NOT NULL DEFAULT now(),
    last_synced_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE youtube_oauth_states (
    id uuid PRIMARY KEY,
    state_hash char(64) NOT NULL UNIQUE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX youtube_oauth_states_user_id_idx ON youtube_oauth_states(user_id);
CREATE INDEX youtube_oauth_states_expires_at_idx ON youtube_oauth_states(expires_at);
