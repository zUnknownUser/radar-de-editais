CREATE TABLE monitored_sources (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
url text NOT NULL UNIQUE CHECK (url ~ '^https://'),
allowed_host text NOT NULL,
enabled boolean NOT NULL DEFAULT false,
interval_seconds integer NOT NULL DEFAULT 86400 CHECK (interval_seconds BETWEEN 300 AND 604800),
next_check_at timestamptz NOT NULL DEFAULT now(),
lease_token uuid,
lease_until timestamptz,
last_sha256 text CHECK (last_sha256 IS NULL OR last_sha256 ~ '^[0-9a-f]{64}$'),
last_checked_at timestamptz,
consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures BETWEEN 0 AND 100),
last_error text,
CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);
CREATE INDEX monitored_sources_due ON monitored_sources(next_check_at) WHERE enabled;
CREATE TABLE monitor_discoveries (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
source_id uuid NOT NULL REFERENCES monitored_sources(id),
sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
run_id uuid NOT NULL REFERENCES ingestion_runs(id),
first_seen_at timestamptz NOT NULL DEFAULT now(),
last_seen_at timestamptz NOT NULL DEFAULT now(),
review_state text NOT NULL DEFAULT 'pending' CHECK (review_state IN ('pending','reviewed','dismissed')),
UNIQUE(source_id, sha256)
);
