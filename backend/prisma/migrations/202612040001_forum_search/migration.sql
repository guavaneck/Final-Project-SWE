CREATE TABLE search_queries (
    query varchar(120) NOT NULL,
    user_id uuid NOT NULL,
    searched_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT search_queries_pkey PRIMARY KEY (query, user_id),
    CONSTRAINT search_queries_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX search_queries_searched_at_idx ON search_queries (searched_at);

CREATE INDEX posts_search_idx ON posts USING GIN ((
    setweight(to_tsvector('simple', title), 'A') || setweight(to_tsvector('simple', coalesce(body, '')), 'D')
)) WHERE deleted_at IS NULL;

CREATE INDEX communities_search_idx ON communities USING GIN ((
    to_tsvector('simple', slug || ' ' || name)
)) WHERE visibility = 'public';
