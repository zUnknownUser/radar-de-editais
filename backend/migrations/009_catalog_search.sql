-- Accent-insensitive prefix search without an extension or a table rewrite.
-- Bind function references when creating the functions. PostgreSQL builds
-- indexes with a restricted search_path, including during restore.
CREATE FUNCTION catalog_fold(input text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN lower(regexp_replace(normalize(input, NFD), U&'[\0300-\036f]', '', 'g'));

CREATE FUNCTION catalog_terms(title text, organization text, area text) RETURNS tsvector
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN to_tsvector('simple'::regconfig, catalog_fold(title || ' ' || organization || ' ' || area));

-- Trim the same whitespace as String.trim() while keeping the signed editorial
-- source untouched. Oversized legacy labels remain readable on the notice.
CREATE FUNCTION catalog_label(input text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN btrim(input, U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff');

CREATE INDEX opportunities_published_terms_idx ON opportunities
  USING gin(catalog_terms(title, organization, area)) WHERE status = 'published';
CREATE INDEX opportunities_published_area_label_idx ON opportunities
  (catalog_label(area)) WHERE status = 'published';
CREATE INDEX opportunities_published_board_label_idx ON opportunities
  (catalog_label(board)) WHERE status = 'published' AND board IS NOT NULL;

-- Only plain words become prefixes. Preserve web-search syntax for quotes,
-- exclusions, punctuation and OR. Never interpolate input as tsquery syntax.
CREATE FUNCTION catalog_query(input text) RETURNS tsquery
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
BEGIN ATOMIC
  SELECT CASE
    WHEN folded ~ '^[a-z0-9]+([[:space:]]+[a-z0-9]+)*$'
      AND folded !~ '(^|[[:space:]])or([[:space:]]|$)'
    THEN to_tsquery('simple'::regconfig, regexp_replace(folded, '[[:space:]]+', ':* & ', 'g') || ':*')
    ELSE websearch_to_tsquery('simple'::regconfig, folded)
  END
  FROM (SELECT catalog_fold(input) AS folded) q;
END;
