#!/bin/sh
# Synthetic drill only: creates two new random databases in the local test container.
set -eu
umask 077
c=radar-test-db
test "$(docker inspect --format '{{.Config.Image}}' "$c")" = 'postgres:17'
test "$(docker port "$c" 5432/tcp)" = '127.0.0.1:55432'
suffix=$(uuidgen | tr 'A-F' 'a-f' | tr -d '-')
src="radar_drill_src_$suffix"
dst="radar_drill_dst_$suffix"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/radar-drill.XXXXXX")
made_src=0
made_dst=0
cleanup() {
  failed=0
  if [ "$made_dst" = 1 ]; then
    if docker exec "$c" dropdb -U postgres "$dst"; then made_dst=0; else failed=1; fi
  fi
  if [ "$made_src" = 1 ]; then
    if docker exec "$c" dropdb -U postgres "$src"; then made_src=0; else failed=1; fi
  fi
  rm -rf "$tmp" || failed=1
  [ "$failed" = 0 ]
}
trap 'cleanup || echo "Local drill cleanup failed" >&2' EXIT
trap 'exit 1' HUP INT TERM
docker exec "$c" createdb -U postgres -T template0 "$src"
made_src=1
docker exec "$c" createdb -U postgres -T template0 "$dst"
made_dst=1
for f in backend/migrations/*.sql; do
  docker exec -i "$c" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$src" < "$f"
done
docker exec "$c" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$src" -c "INSERT INTO source_documents(id,url,sha256,page_count) VALUES ('11111111-1111-4111-8111-111111111111','https://example.org/fake.pdf',repeat('a',64),5); INSERT INTO opportunities(id,title,organization,area,source_id,source_page) VALUES ('22222222-2222-4222-8222-222222222222','Synthetic','Example','Test','11111111-1111-4111-8111-111111111111',1); INSERT INTO sections(id,opportunity_id,title,position) VALUES ('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','Section',0); INSERT INTO topics(id,section_id,title,position,page_start,page_end) VALUES ('44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','Topic',0,2,3);"
docker exec "$c" pg_dump -U postgres -Fc --no-owner --no-acl "$src" > "$tmp/db.dump"
test -s "$tmp/db.dump"
docker exec -i "$c" pg_restore -U postgres --no-owner --no-acl --exit-on-error -d "$dst" < "$tmp/db.dump"
value=$(docker exec "$c" psql -X -At -U postgres -d "$dst" -c "SELECT count(*) FROM opportunities o JOIN source_documents d ON d.id=o.source_id JOIN sections s ON s.opportunity_id=o.id JOIN topics t ON t.section_id=s.id WHERE o.status='draft' AND d.url='https://example.org/fake.pdf' AND d.sha256=repeat('a',64) AND t.page_start=2 AND t.page_end=3")
test "$value" = 1
if docker exec "$c" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$dst" -c "UPDATE opportunities SET status='published', reviewed_by='synthetic', reviewed_at=now()" >/dev/null 2>"$tmp/gate.err"; then
  echo 'FAIL: direct draft publication was accepted' >&2
  exit 1
fi
grep -F "review before publishing" "$tmp/gate.err" >/dev/null
test "$(docker exec "$c" psql -X -At -U postgres -d "$dst" -c "SELECT status FROM opportunities")" = draft
cleanup
trap - EXIT HUP INT TERM
echo 'PASS: synthetic local PostgreSQL dump/restore and editorial gate'
