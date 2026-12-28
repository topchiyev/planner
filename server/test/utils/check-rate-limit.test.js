const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

describe('Fixed-window rate limit', () => {
  const check = (key, options = {}) =>
    sails.helpers.utils.checkRateLimit.with({ key, windowSeconds: 60, max: 3, ...options });

  it('reserves the entire cost or none, without affecting other accounts', () => {
    const key = randomUUID();
    assert.equal(check(key).count, 1);
    const denied = check(key, { cost: 3 });
    assert.ok(denied.isExceeded);
    assert.ok(denied.retryAfterSeconds > 0 && denied.retryAfterSeconds <= 60);
    assert.equal(check(key, { cost: 2 }).isExceeded, false);
    assert.equal(check(key).isExceeded, true);
    assert.equal(check(randomUUID(), { cost: 3 }).isExceeded, false);
  });

  it('admits requests again after the window resets', () => {
    const key = randomUUID();
    assert.equal(check(key, { cost: 3, windowSeconds: 0 }).count, 3);
    assert.deepEqual(check(key), { count: 1, isExceeded: false, retryAfterSeconds: 0 });
  });
});
