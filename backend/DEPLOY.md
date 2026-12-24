# API deployment (testing)
Use a dedicated test project and database; do not use mock authentication for a public deployment.
The backend requires DATABASE_URL and FIREBASE_PROJECT_ID. Apply migrations explicitly with npm run migrate before starting the API. Keep backups and test restore before storing real data.
Firebase Admin uses Application Default Credentials or, for a non-Google runtime, FIREBASE_SERVICE_ACCOUNT_JSON. The JSON must be a service account from the configured project. Do not commit, print or place it in a command line. Prefer a dedicated account with only the permissions needed for token revocation checks; rotate and revoke its key when no longer needed.
If both GOOGLE_APPLICATION_CREDENTIALS and FIREBASE_SERVICE_ACCOUNT_JSON are set, startup fails. The API requests an OAuth access token before listening. This checks that a credential can obtain a token; it does not prove IAM permissions or end-to-end authentication. Test a real ID token and a revoked token in an isolated environment before exposure.
The server rejects FIREBASE_AUTH_EMULATOR_HOST. The experimental monitor is a separate process and must not be started in production without further validation.
