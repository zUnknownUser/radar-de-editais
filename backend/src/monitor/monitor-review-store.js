'use strict';
const queue = require('./monitor-queue');
const review = require('./monitor-review');
function monitorReviewStore(pool) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') throw new Error('MONITOR_REVIEW_POOL');
  return {
    listPending: after => queue.listPending(pool, after),
    show: id => queue.show(pool, id),
    page: (id, number) => queue.page(pool, id, number),
    transition: input => review.transition(pool, input)
  };
}
module.exports = { monitorReviewStore };
