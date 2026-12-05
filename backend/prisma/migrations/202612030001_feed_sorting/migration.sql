ALTER TABLE posts ADD COLUMN hot_rank double precision NOT NULL DEFAULT 0;

CREATE FUNCTION post_hot_rank(score integer, created_at timestamptz) RETURNS double precision AS $$
    SELECT sign(score::double precision) * log(greatest(abs(score), 1)::double precision)
        + extract(epoch FROM created_at)::double precision / 45000
$$ LANGUAGE sql;

CREATE FUNCTION set_post_hot_rank() RETURNS trigger AS $$
BEGIN
    NEW.hot_rank := post_hot_rank(NEW.score, NEW.created_at);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER posts_hot_rank BEFORE INSERT OR UPDATE OF score, created_at ON posts
    FOR EACH ROW EXECUTE FUNCTION set_post_hot_rank();

UPDATE posts SET hot_rank = post_hot_rank(score, created_at);

CREATE INDEX posts_community_id_hot_rank_id_idx ON posts (community_id, hot_rank DESC, id DESC);
CREATE INDEX posts_community_id_score_created_at_id_idx ON posts (community_id, score DESC, created_at DESC, id DESC);
