-- The search is disposable. Keep only the last explicit interest per user.
ALTER TABLE interest_searches ADD COLUMN valid_until timestamptz;
CREATE TABLE saved_interests (
  uid text PRIMARY KEY CHECK (length(uid) BETWEEN 1 AND 128),
  term text NOT NULL CHECK (length(term) BETWEEN 2 AND 100),
  last_search_id uuid REFERENCES interest_searches(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX saved_interests_search ON saved_interests(last_search_id);
INSERT INTO saved_interests(uid,term,last_search_id,updated_at)
  SELECT DISTINCT ON (uid) uid,term,id,created_at FROM interest_searches ORDER BY uid,created_at DESC,id DESC;
