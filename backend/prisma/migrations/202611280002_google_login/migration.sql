CREATE TABLE google_identities (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    google_sub varchar(255) NOT NULL UNIQUE,
    email varchar(320) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE google_login_oauth_states (
    id uuid PRIMARY KEY,
    state_hash char(64) NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX google_login_oauth_states_expires_at_idx ON google_login_oauth_states(expires_at);

CREATE TABLE google_login_codes (
    id uuid PRIMARY KEY,
    code_hash char(64) NOT NULL UNIQUE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX google_login_codes_expires_at_idx ON google_login_codes(expires_at);
