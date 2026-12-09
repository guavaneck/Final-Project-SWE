-- User settings: birthday, private accounts with follow requests, and Google sign-in controls.
ALTER TABLE users
    ADD COLUMN birthday date,
    ADD COLUMN is_private boolean NOT NULL DEFAULT false,
    ADD COLUMN google_sign_in_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE follow_requests (
    requester_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (requester_id, target_id)
);
CREATE INDEX follow_requests_target_id_created_at_idx ON follow_requests (target_id, created_at);

ALTER TABLE google_login_oauth_states
    ADD COLUMN link_user_id uuid REFERENCES users(id) ON DELETE CASCADE;
