'use strict';
const { verifiedSession } = require('./auth');

function reviewerGuard(verify, { bindActor = false } = {}) {
  return async function authorize(req, reply) {
    const token = await verifiedSession(req, reply, verify);
    if (!token) return reply;
    if (!token.uid.trim() || !token.uid.isWellFormed() || token.uid.trim() !== token.uid ||
        /[\u0000-\u001f\u007f]/.test(token.uid)) return reply.code(401).send({ error: 'unauthorized' });
    if (!Object.hasOwn(token, 'radar_monitor_reviewer') || token.radar_monitor_reviewer !== true)
      return reply.code(403).send({ error: 'forbidden' });
    if (bindActor) req.discoveryActor = token.uid;
  };
}

module.exports = { reviewerGuard };
