# API deployment (testing)
Use a dedicated test project and database; do not use mock authentication for a public deployment.
The backend requires DATABASE_URL and FIREBASE_PROJECT_ID. Apply migrations explicitly with npm run migrate before starting the API. Keep backups and test restore before storing real data.
Firebase Admin uses Application Default Credentials or, for a non-Google runtime, FIREBASE_SERVICE_ACCOUNT_JSON. The JSON must be a service account from the configured project. Do not commit, print or place it in a command line. Prefer a dedicated account with only the permissions needed for token revocation checks; rotate and revoke its key when no longer needed.
If both GOOGLE_APPLICATION_CREDENTIALS and FIREBASE_SERVICE_ACCOUNT_JSON are set, startup fails. The API requests an OAuth access token before listening. This checks that a credential can obtain a token; it does not prove IAM permissions or end-to-end authentication. Test a real ID token and a revoked token in an isolated environment before exposure.
The server rejects FIREBASE_AUTH_EMULATOR_HOST. The experimental monitor is a separate process and must not be started in production without further validation.

## Catalog authentication rollout

This is a breaking change for older clients. Release the iOS and Android updates first. Both must send `Authorization: Bearer <Firebase ID token>` on every catalog request, including search, pagination and detail. Confirm that the updated clients are available and plan how to handle older versions before deploying the API change.

After deployment, `GET /v1/opportunities` and `GET /v1/opportunities/:id` use the same Firebase ID token verifier as `/v1/me`. Both return `401` for missing or invalid credentials and set `Cache-Control: no-store`. Clear any previously cached public catalog responses at the proxy or CDN. Keep `GET /health` accessible without a token. It checks the process only. Use `GET /ready` for traffic readiness. It checks the database and required catalog functions and columns, returning HTTP 503 on failure. The application checks this schema before listening. A verifier outage also returns 503 with `Retry-After`. Only refresh credentials on 401. Logs use route patterns and omit raw errors, payloads and authorization headers.

Apply all migrations with `npm run migrate` before deploying the service. The runner checks file digests and fills gaps in the migration history. The monitor migrations 006 and 007 protect source URLs and record review decisions. Applying them does not start the worker. Migration 009 requires PostgreSQL 14 or later with a UTF-8 database. It adds search functions and partial indexes without changing the reviewed content or its digest.

In an isolated environment, check both catalog routes with no token, a revoked token and a valid token. Confirm that a signed-in user can search, paginate and open a published item and that signing out stops further catalog access.

## Catalog filters

Migration `008_catalog_filters.sql` adds nullable columns and indexes on published notices. Apply it and `009_catalog_search.sql` before serving the new catalog routes. Allow for PostgreSQL write locks while building the indexes. Deploy the API before enabling filter controls in the apps. Existing authenticated requests without filters continue to work. All catalog endpoints, including the two below, require a Firebase ID token and return `Cache-Control: no-store`.

* `GET /v1/opportunities/filters` takes no parameters. It returns `{"boards":[],"ufs":[],"areas":[]}` with distinct, sorted, nonempty values from published opportunities. Empty arrays mean that there are no verified values for that field.
* `GET /v1/opportunities/count` accepts the same search criteria as the list, without pagination. It returns the total number of matches as `{"count":0}` when there are none.
* `GET /v1/opportunities` applies all criteria before ordering by update time and ID, then applies `limit` (1–100, default 20) and `offset` (nonnegative safe integer, default 0). Keep the same criteria when requesting the next page. Use the returned `nextOffset` until it is null. Both the catalog and account state load one extra row to detect a real continuation, including beyond offset 10000.
* Submit JSON booleans for `value` and integers for `expectedVersion` on state writes. Malformed values return HTTP 400. HTTP 404 on a state write affects only that target. Retain the local edit and allow other writes to proceed.

| Optional criterion | Accepted values |
| --- | --- |
| `q` | Up to 100 characters in title, organization or area. Plain words support prefixes and accent-insensitive matching. Quoted phrases, exclusions and OR retain web-search syntax. |
| `id` | Repeat up to 100 UUIDs per request to resolve saved items independent of the loaded pages. Use `limit=100` and combine with other filters as needed. Only published notices are returned. |
| `board`, `area` | Up to five occurrences of each key, up to 200 characters per value. Use the exact labels from `/filters`. Leading and trailing whitespace is trimmed consistently. Legacy labels longer than 200 characters remain readable in the notice and are excluded from filter choices. |
| `uf` | Up to 28 occurrences. Use uppercase Brazilian state codes, DF or `BR` for explicitly nationwide notices. |
| `registrationStatus` | One of `open`, `upcoming`, `closed`, `unknown`. |
| `deadlineDays` | One of `0`, `7`, `15`, `30`. The closing date must be between today and today plus that number of days, inclusive. Zero means today. A closing date alone is sufficient for this filter. |

Encode each value as UTF-8 and repeat the key for alternatives. Values within a key are combined with OR, different keys with AND. For example, `/v1/opportunities/count?area=Sa%C3%BAde&uf=DF&uf=GO&registrationStatus=open&deadlineDays=7` counts open health notices in either DF or GO whose deadline is today or within the following seven days. Invalid criteria return HTTP 400.

Both list and detail include `registrationStatus` and omit missing `board`, `uf`, `registrationStart` and `registrationEnd` values. Calendar dates use `YYYY-MM-DD` in `America/Sao_Paulo`. A future start yields `upcoming` and a past end yields `closed`. Only a known range covering today, including both endpoints, yields `open`. All other cases return `unknown`. Older records retain their original area and initially have no dates, board or UF. See [editorial instructions](EDITORIAL.md#banca-local-e-inscrições) to enrich them before review and publication.

## Synthetic local dump/restore drill
From the repository root, run `sh backend/test/backup-restore-local.sh`. This requires Docker, uuidgen and an already-running, dedicated local `radar-test-db` container using `postgres:17` with 5432 bound only to `127.0.0.1:55432`. Do not point it at a container containing real data.

The drill creates two randomly named databases, applies the SQL migrations directly, inserts synthetic records, dumps and restores them, and checks relationships, provenance and the editorial gate. It removes the databases it created and its temporary dump on normal completion or trappable failure; abrupt termination can leave artifacts. Verify and clean up only the specific artifacts from an interrupted run.

This is not an operational backup or production recovery test. It does not cover the migration runner's tracking table, PDF files, roles or ACLs, concurrent writes, managed backups, RPO or RTO. Before storing real data, define and independently test a complete environment-specific backup and recovery procedure.
