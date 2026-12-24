CREATE TABLE source_documents (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
url text NOT NULL CHECK (url ~ '^https://'),
sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
page_count integer NOT NULL CHECK (page_count > 0),
collected_at timestamptz NOT NULL DEFAULT now(),
UNIQUE (url, sha256)
);
CREATE TABLE opportunities (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
title text NOT NULL CHECK (length(trim(title)) > 0),
organization text NOT NULL CHECK (length(trim(organization)) > 0),
area text NOT NULL CHECK (length(trim(area)) > 0),
source_id uuid NOT NULL REFERENCES source_documents(id),
source_page integer NOT NULL CHECK (source_page > 0),
status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','published')),
reviewed_at timestamptz,
reviewed_by text,
updated_at timestamptz NOT NULL DEFAULT now(),
search_vector tsvector GENERATED ALWAYS AS (to_tsvector('portuguese'::regconfig, title || ' ' || organization || ' ' || area)) STORED,
CHECK (status = 'draft' OR (reviewed_at IS NOT NULL AND length(trim(reviewed_by)) > 0))
);
CREATE INDEX opportunities_search_idx ON opportunities USING gin(search_vector);
CREATE INDEX opportunities_published_idx ON opportunities(updated_at DESC, id) WHERE status = 'published';
CREATE TABLE sections (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
opportunity_id uuid NOT NULL REFERENCES opportunities(id),
title text NOT NULL CHECK (length(trim(title)) > 0),
position integer NOT NULL CHECK (position >= 0),
UNIQUE (opportunity_id, position)
);
CREATE TABLE topics (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
section_id uuid NOT NULL REFERENCES sections(id),
title text NOT NULL CHECK (length(trim(title)) > 0),
position integer NOT NULL CHECK (position >= 0),
page_start integer NOT NULL CHECK (page_start > 0),
page_end integer NOT NULL CHECK (page_end >= page_start),
UNIQUE (section_id, position)
);
CREATE TABLE favorites (
uid text NOT NULL,
opportunity_id uuid NOT NULL REFERENCES opportunities(id),
saved boolean NOT NULL,
version integer NOT NULL CHECK (version > 0),
updated_at timestamptz NOT NULL DEFAULT now(),
PRIMARY KEY (uid, opportunity_id)
);
CREATE TABLE progress (
uid text NOT NULL,
topic_id uuid NOT NULL REFERENCES topics(id),
completed boolean NOT NULL,
version integer NOT NULL CHECK (version > 0),
updated_at timestamptz NOT NULL DEFAULT now(),
PRIMARY KEY (uid, topic_id)
);
CREATE INDEX favorites_sync_idx ON favorites(uid, updated_at, opportunity_id);
CREATE INDEX progress_sync_idx ON progress(uid, updated_at, topic_id);
ALTER TABLE opportunities ADD CONSTRAINT review_required CHECK (status = 'draft' OR (reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL AND length(trim(reviewed_by)) > 0));
CREATE FUNCTION validate_publication() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pages integer;
BEGIN
IF NEW.status = 'published' THEN
SELECT page_count INTO pages FROM source_documents WHERE id = NEW.source_id FOR SHARE;
IF NEW.source_page > pages OR NOT EXISTS (SELECT 1 FROM sections WHERE opportunity_id = NEW.id) OR EXISTS (SELECT 1 FROM sections s WHERE s.opportunity_id = NEW.id AND NOT EXISTS (SELECT 1 FROM topics t WHERE t.section_id = s.id)) OR EXISTS (SELECT 1 FROM sections s JOIN topics t ON t.section_id = s.id WHERE s.opportunity_id = NEW.id AND t.page_end > pages) THEN
RAISE EXCEPTION 'publication requires referenced pages and non-empty sections';
END IF;
END IF;
NEW.updated_at := now();
RETURN NEW;
END $$;
CREATE TRIGGER publication_guard BEFORE INSERT OR UPDATE ON opportunities FOR EACH ROW EXECUTE FUNCTION validate_publication();
CREATE FUNCTION guard_section() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
IF TG_OP <> 'INSERT' THEN
SELECT status INTO st FROM opportunities WHERE id = OLD.opportunity_id FOR UPDATE;
IF st = 'published' THEN RAISE EXCEPTION 'unpublish before editing sections'; END IF;
END IF;
IF TG_OP <> 'DELETE' THEN
SELECT status INTO st FROM opportunities WHERE id = NEW.opportunity_id FOR UPDATE;
IF st = 'published' THEN RAISE EXCEPTION 'unpublish before editing sections'; END IF;
RETURN NEW;
END IF;
RETURN OLD;
END $$;
CREATE TRIGGER section_guard BEFORE INSERT OR UPDATE OR DELETE ON sections FOR EACH ROW EXECUTE FUNCTION guard_section();
CREATE FUNCTION guard_topic() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
IF TG_OP <> 'INSERT' THEN
SELECT o.status INTO st FROM opportunities o JOIN sections s ON s.opportunity_id = o.id WHERE s.id = OLD.section_id FOR UPDATE OF o;
IF st = 'published' THEN RAISE EXCEPTION 'unpublish before editing topics'; END IF;
END IF;
IF TG_OP <> 'DELETE' THEN
SELECT o.status INTO st FROM opportunities o JOIN sections s ON s.opportunity_id = o.id WHERE s.id = NEW.section_id FOR UPDATE OF o;
IF st = 'published' THEN RAISE EXCEPTION 'unpublish before editing topics'; END IF;
RETURN NEW;
END IF;
RETURN OLD;
END $$;
CREATE TRIGGER topic_guard BEFORE INSERT OR UPDATE OR DELETE ON topics FOR EACH ROW EXECUTE FUNCTION guard_topic();
CREATE FUNCTION guard_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF EXISTS (SELECT 1 FROM opportunities WHERE source_id = OLD.id AND status = 'published') THEN RAISE EXCEPTION 'unpublish before editing source'; END IF;
IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
RETURN NEW;
END $$;
CREATE TRIGGER source_guard BEFORE UPDATE OR DELETE ON source_documents FOR EACH ROW EXECUTE FUNCTION guard_source();
