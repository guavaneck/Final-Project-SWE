ALTER TYPE post_type ADD VALUE 'pico8';

ALTER TABLE posts DROP CONSTRAINT posts_check;
ALTER TABLE posts ADD CONSTRAINT posts_check CHECK (
    deleted_at IS NOT NULL
    OR (post_type = 'text' AND body IS NOT NULL AND external_url IS NULL)
    OR (post_type = 'link' AND external_url IS NOT NULL)
    OR post_type = 'media'
    OR post_type::text = 'pico8'
);

CREATE TABLE post_game_files (
    post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    name varchar(120) NOT NULL,
    content bytea NOT NULL,
    PRIMARY KEY (post_id, name)
);
