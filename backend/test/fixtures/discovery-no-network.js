'use strict';
// Subprocess fixture only. Any unexpected collection attempt fails this test.
const blocked = () => process.exit(72);
require('node:dns/promises').Resolver.prototype.resolve4 = blocked;
require('node:https').get = blocked;
