CREATE TABLE editorial_imports (
run_id uuid NOT NULL REFERENCES ingestion_runs(id),
editor_key text NOT NULL CHECK (length(trim(editor_key)) BETWEEN 1 AND 100),
payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
opportunity_id uuid NOT NULL UNIQUE REFERENCES opportunities(id),
PRIMARY KEY(run_id,editor_key)
);
CREATE FUNCTION freeze_reviewed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF OLD.status='draft' AND NEW.status='reviewed' THEN PERFORM 1 FROM source_documents WHERE id=NEW.source_id FOR SHARE; END IF;
IF OLD.status='draft' AND NEW.status='published' THEN RAISE EXCEPTION 'review before publishing'; END IF;
IF OLD.status IN ('reviewed','published') THEN
IF (NEW.title,NEW.organization,NEW.area,NEW.source_id,NEW.source_page) IS DISTINCT FROM (OLD.title,OLD.organization,OLD.area,OLD.source_id,OLD.source_page) THEN RAISE EXCEPTION 'return to draft before editing'; END IF;
IF NEW.status <> 'draft' AND (NEW.reviewed_at,NEW.reviewed_by) IS DISTINCT FROM (OLD.reviewed_at,OLD.reviewed_by) THEN RAISE EXCEPTION 'return to draft before changing review'; END IF;
IF OLD.status='published' AND NEW.status='reviewed' THEN RAISE EXCEPTION 'return to draft first'; END IF;
IF NEW.status='draft' THEN NEW.reviewed_at := NULL; NEW.reviewed_by := NULL; END IF;
END IF;
RETURN NEW;
END $$;
CREATE TRIGGER freeze_review BEFORE UPDATE ON opportunities FOR EACH ROW EXECUTE FUNCTION freeze_reviewed();
CREATE OR REPLACE FUNCTION guard_section() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
IF TG_OP <> 'INSERT' THEN
SELECT status INTO st FROM opportunities WHERE id = OLD.opportunity_id FOR UPDATE;
IF st <> 'draft' THEN RAISE EXCEPTION 'return to draft before editing sections'; END IF;
END IF;
IF TG_OP <> 'DELETE' THEN
SELECT status INTO st FROM opportunities WHERE id = NEW.opportunity_id FOR UPDATE;
IF st <> 'draft' THEN RAISE EXCEPTION 'return to draft before editing sections'; END IF;
END IF;
IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_topic() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
IF TG_OP <> 'INSERT' THEN
SELECT o.status INTO st FROM opportunities o JOIN sections s ON s.opportunity_id=o.id WHERE s.id=OLD.section_id FOR UPDATE OF o;
IF st <> 'draft' THEN RAISE EXCEPTION 'return to draft before editing topics'; END IF;
END IF;
IF TG_OP <> 'DELETE' THEN
SELECT o.status INTO st FROM opportunities o JOIN sections s ON s.opportunity_id=o.id WHERE s.id=NEW.section_id FOR UPDATE OF o;
IF st <> 'draft' THEN RAISE EXCEPTION 'return to draft before editing topics'; END IF;
END IF;
IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF EXISTS (SELECT 1 FROM opportunities WHERE source_id=OLD.id AND status IN ('reviewed','published')) THEN RAISE EXCEPTION 'return to draft before editing source'; END IF;
IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
RETURN NEW;
END $$;
