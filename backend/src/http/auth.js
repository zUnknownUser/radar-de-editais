'use strict';

const credentialErrors = new Set([
  'auth/argument-error', 'auth/invalid-argument', 'auth/invalid-id-token',
  'auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled',
  'auth/user-not-found', 'auth/tenant-id-mismatch', 'auth/invalid-uid'
]);

async function verifiedSession(req, reply, verify) {
  reply.header('Cache-Control', 'no-store');
  const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || '');
  if (match) {
    try {
      const token = await verify(match[1]);
      if (token && token.firebase?.sign_in_provider !== 'anonymous' &&
          typeof token.uid === 'string' && token.uid.length > 0 && token.uid.length <= 128) {
        return token;
      }
    } catch (error) {
      // Deny access either way. Only rejected credentials should trigger a token refresh.
      // Firebase Admin can wrap a failed certificate request in argument-error.
      const keyFetchFailed = error?.code === 'auth/argument-error' &&
        /^Error (fetching (public keys|Json Web Keys)|while making request|while parsing response data)/.test(error.message);
      if (keyFetchFailed || !credentialErrors.has(error?.code)) {
        const unavailable = new Error('verification_unavailable');
        unavailable.statusCode = 503;
        throw unavailable;
      }
    }
  }
  reply.code(401).send({ error: 'unauthorized' });
  return null;
}

function makeAuth(verify) {
  return async function auth(req, reply) {
    const token = await verifiedSession(req, reply, verify);
    if (!token) return reply;
    req.uid = token.uid;
  };
}
module.exports = { makeAuth, verifiedSession };
