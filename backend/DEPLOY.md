# API deployment (testing)
Use a dedicated test project and database; do not use mock authentication for a public deployment.
The backend requires DATABASE_URL and FIREBASE_PROJECT_ID. Apply migrations explicitly with npm run migrate before starting the API. Keep backups and test restore before storing real data.
Firebase Admin uses Application Default Credentials or, for a non-Google runtime, FIREBASE_SERVICE_ACCOUNT_JSON. The JSON must be a service account from the configured project. Do not commit, print or place it in a command line. Prefer a dedicated account with only the permissions needed for token revocation checks; rotate and revoke its key when no longer needed.
If both GOOGLE_APPLICATION_CREDENTIALS and FIREBASE_SERVICE_ACCOUNT_JSON are set, startup fails. The API requests an OAuth access token before listening. This checks that a credential can obtain a token; it does not prove IAM permissions or end-to-end authentication. Test a real ID token and a revoked token in an isolated environment before exposure.
The server rejects FIREBASE_AUTH_EMULATOR_HOST. The experimental monitor is a separate process and must not be started in production without further validation.

## Synthetic local dump/restore drill
From the repository root, run `sh backend/test/backup-restore-local.sh`. This requires Docker, uuidgen and an already-running, dedicated local `radar-test-db` container using `postgres:17` with 5432 bound only to `127.0.0.1:55432`. Do not point it at a container containing real data.

The drill creates two randomly named databases, applies the SQL migrations directly, inserts synthetic records, dumps and restores them, and checks relationships, provenance and the editorial gate. It removes the databases it created and its temporary dump on normal completion or trappable failure; abrupt termination can leave artifacts. Verify and clean up only the specific artifacts from an interrupted run.

This is not an operational backup or production recovery test. It does not cover the migration runner's tracking table, PDF files, roles or ACLs, concurrent writes, managed backups, RPO or RTO. Before storing real data, define and independently test a complete environment-specific backup and recovery procedure.
