-- Persist backoff independently of the job that will be deleted at expiry.
ALTER TABLE saved_interests ADD COLUMN retry_step smallint NOT NULL DEFAULT 0
  CHECK (retry_step BETWEEN 0 AND 4);

-- Existing partial/failed jobs can otherwise hold the saved term for 24 hours.
-- Keep earlier expiry and the independent discovery_source_status cooldown.
UPDATE interest_searches SET valid_until = LEAST(valid_until, finished_at + interval '15 minutes')
  WHERE state IN ('failed','partial');
UPDATE saved_interests i SET retry_step = 1
  FROM interest_searches q WHERE q.id=i.last_search_id AND q.uid=i.uid AND q.term=i.term
    AND q.state IN ('failed','partial');

CREATE INDEX saved_interests_due ON saved_interests(updated_at,uid) WHERE last_search_id IS NULL;
