CREATE TABLE ingestion_runs (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
url text NOT NULL CHECK (url ~ '^https://'),
sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
extractor_version text NOT NULL,
status text NOT NULL CHECK (status IN ('complete','failed')),
source_id uuid REFERENCES source_documents(id),
error_code text,
updated_at timestamptz NOT NULL DEFAULT now(),
UNIQUE(url,sha256,extractor_version),
CHECK ((status='complete' AND source_id IS NOT NULL AND error_code IS NULL) OR (status='failed' AND source_id IS NULL AND error_code IS NOT NULL))
);
CREATE TABLE ingested_pages (
run_id uuid NOT NULL REFERENCES ingestion_runs(id),
page_number integer NOT NULL CHECK (page_number > 0),
text_content text NOT NULL,
has_text boolean NOT NULL,
PRIMARY KEY(run_id,page_number)
);
