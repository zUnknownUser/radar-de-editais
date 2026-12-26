-- Missing fields stay unknown. A value and its PDF page always travel together.
ALTER TABLE opportunities
  ADD COLUMN role_title text CHECK (role_title = btrim(role_title) AND length(role_title) BETWEEN 1 AND 200
                                    AND role_title !~ '[[:cntrl:]]' AND role_title ~ '[^[:space:]]'),
  ADD COLUMN role_page integer CHECK (role_page BETWEEN 1 AND 2000),
  ADD COLUMN salary_text text CHECK (salary_text = btrim(salary_text) AND length(salary_text) BETWEEN 1 AND 500
                                     AND salary_text !~ '[[:cntrl:]]' AND salary_text ~ '[^[:space:]]'),
  ADD COLUMN salary_page integer CHECK (salary_page BETWEEN 1 AND 2000),
  ADD COLUMN exam_date date CHECK (exam_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  ADD COLUMN exam_date_page integer CHECK (exam_date_page BETWEEN 1 AND 2000),
  ADD CONSTRAINT role_evidence CHECK ((role_title IS NULL) = (role_page IS NULL)),
  ADD CONSTRAINT salary_evidence CHECK ((salary_text IS NULL) = (salary_page IS NULL)),
  ADD CONSTRAINT exam_date_evidence CHECK ((exam_date IS NULL) = (exam_date_page IS NULL));

CREATE FUNCTION guard_editorial_summary() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Compatibility fence only, not authorization. Pre-summary CLIs do not read
  -- these pages or include these fields in the editorial digest.
  IF NEW.status IN ('reviewed','published') AND NEW.status IS DISTINCT FROM OLD.status
     AND (NEW.role_title IS NOT NULL OR NEW.salary_text IS NOT NULL OR NEW.exam_date IS NOT NULL)
     AND current_setting('radar.summary_version', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'editorial summary requires updated reviewer';
  END IF;
  IF (OLD.status <> 'draft' OR NEW.status <> 'draft') AND
     (OLD.role_title, OLD.role_page, OLD.salary_text, OLD.salary_page, OLD.exam_date, OLD.exam_date_page)
       IS DISTINCT FROM
     (NEW.role_title, NEW.role_page, NEW.salary_text, NEW.salary_page, NEW.exam_date, NEW.exam_date_page) THEN
    RAISE EXCEPTION 'return to draft before editing editorial summary';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER editorial_summary_guard BEFORE UPDATE ON opportunities
  FOR EACH ROW EXECUTE FUNCTION guard_editorial_summary();
