'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { firebaseOptions } = require('../src/firebase-config');
const project = 'test-project';
const fake = { type: 'service_account', project_id: project, client_email: 'test@example.invalid', private_key: 'not-a-real-key' };
const stub = { applicationDefault: () => 'adc', cert: value => ({ account: value }) };
test('uses ADC when JSON is absent', () => {
  assert.deepEqual(firebaseOptions({ FIREBASE_PROJECT_ID: project }, stub), { projectId: project, credential: 'adc' });
  assert.throws(() => firebaseOptions({}, stub), /Missing Firebase project/);
});
test('uses a matching service account without logging it', () => {
  const options = firebaseOptions({ FIREBASE_PROJECT_ID: project, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(fake) }, stub);
  assert.equal(options.projectId, project);
  assert.deepEqual(options.credential.account, fake);
});
test('rejects invalid, mismatched or ambiguous configuration with sanitized errors', () => {
  for (const raw of ['', 'secret-not-json', JSON.stringify({ ...fake, project_id: 'other' }), JSON.stringify({ ...fake, private_key: '' })]) {
    assert.throws(() => firebaseOptions({ FIREBASE_PROJECT_ID: project, FIREBASE_SERVICE_ACCOUNT_JSON: raw }, stub), err => err.message === 'Invalid Firebase credential');
  }
  assert.throws(() => firebaseOptions({ FIREBASE_PROJECT_ID: project, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(fake), GOOGLE_APPLICATION_CREDENTIALS: '/tmp/x' }, stub), /Ambiguous/);
  assert.throws(() => firebaseOptions({ FIREBASE_PROJECT_ID: project, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(fake) }), err => err.message === 'Invalid Firebase credential');
});
test('SDK accepts the service-account JSON shape without network access', async () => {
  const { generateKeyPairSync } = require('node:crypto');
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = { ...fake, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
  const app = initializeApp(firebaseOptions({ FIREBASE_PROJECT_ID: project, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(account) }), 'shape-test');
  assert.equal(typeof app.options.credential.getAccessToken, 'function');
  await deleteApp(app);
});
