-- Existing notices have no inferred organizer, location or registration window.
ALTER TABLE opportunities
  ADD COLUMN board text CHECK (board = btrim(board) AND length(board) BETWEEN 1 AND 200 AND board ~ '[^[:space:]]'),
  ADD COLUMN uf text CHECK (uf IN (
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
    'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO','BR'
  )),
  ADD COLUMN registration_start date CHECK (registration_start BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  ADD COLUMN registration_end date CHECK (registration_end BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  ADD CONSTRAINT registration_order CHECK (registration_start <= registration_end);

-- Keep the existing review guard intact and protect the new editorial fields too.
CREATE FUNCTION guard_catalog_metadata() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.status <> 'draft' OR NEW.status <> 'draft') AND
     (OLD.board, OLD.uf, OLD.registration_start, OLD.registration_end) IS DISTINCT FROM
     (NEW.board, NEW.uf, NEW.registration_start, NEW.registration_end) THEN
    RAISE EXCEPTION 'return to draft before editing catalog metadata';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER catalog_metadata_guard BEFORE UPDATE ON opportunities
  FOR EACH ROW EXECUTE FUNCTION guard_catalog_metadata();

CREATE INDEX opportunities_board_idx ON opportunities(board) WHERE status = 'published' AND board IS NOT NULL;
CREATE INDEX opportunities_uf_idx ON opportunities(uf) WHERE status = 'published' AND uf IS NOT NULL;
CREATE INDEX opportunities_area_idx ON opportunities(area) WHERE status = 'published';
CREATE INDEX opportunities_deadline_idx ON opportunities(registration_end) WHERE status = 'published' AND registration_end IS NOT NULL;
