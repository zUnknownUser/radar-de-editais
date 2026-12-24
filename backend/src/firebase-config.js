'use strict';
const { cert, applicationDefault } = require('firebase-admin/app');

function firebaseOptions(env, factories = { cert, applicationDefault }) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('Missing Firebase project');
  const raw = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw === undefined) return { projectId, credential: factories.applicationDefault() };
  if (env.GOOGLE_APPLICATION_CREDENTIALS) throw new Error('Ambiguous Firebase credential');
  let account;
  try { account = JSON.parse(raw); } catch { throw new Error('Invalid Firebase credential'); }
  if (!account || account.type !== 'service_account' || account.project_id !== projectId ||
      typeof account.client_email !== 'string' || !account.client_email ||
      typeof account.private_key !== 'string' || !account.private_key) {
    throw new Error('Invalid Firebase credential');
  }
  try { return { projectId, credential: factories.cert(account) }; }
  catch { throw new Error('Invalid Firebase credential'); }
}
module.exports = { firebaseOptions };
