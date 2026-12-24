-- A monitored source represents one immutable URL; register a new source for a new URL.
CREATE FUNCTION reject_monitored_source_url_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.url IS DISTINCT FROM OLD.url THEN
    RAISE EXCEPTION 'MONITOR_SOURCE_URL_IMMUTABLE';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER monitored_source_url_immutable
BEFORE UPDATE OF url ON monitored_sources
FOR EACH ROW EXECUTE FUNCTION reject_monitored_source_url_change();
