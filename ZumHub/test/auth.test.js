process.env.UPSTASH_REDIS_REST_URL = 'https://kv.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeReq, makeRes, net } = require('./helpers');

const auth = require('../api/auth');

test('login is limited through the shared KV limiter', async () => {
    net.kv.clear();
    const headers = { 'x-forwarded-for': '198.51.100.7' };

    for (let i = 0; i < 5; i++) {
        const res = makeRes();
        await auth(makeReq({ method: 'POST', headers, body: { secret: 'correct-horse-battery' } }), res);
        assert.equal(res.statusCode, 200, `attempt ${i + 1} should pass`);
    }

    const blocked = makeRes();
    await auth(makeReq({ method: 'POST', headers, body: { secret: 'correct-horse-battery' } }), blocked);
    assert.equal(blocked.statusCode, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);

    // the counter lives in KV, not in this instance's memory
    const keys = [...net.kv.keys()].filter(k => k.startsWith('rl:login:198.51.100.7:'));
    assert.equal(keys.length, 1);
    assert.ok(Number(net.kv.get(keys[0])) >= 6);
});

test('a different IP still signs in after the first one is limited', async () => {
    const res = makeRes();
    await auth(makeReq({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.8' }, body: { secret: 'correct-horse-battery' } }), res);
    assert.equal(res.statusCode, 200);
});

test('a wrong secret is rejected without claiming a session', async () => {
    const res = makeRes();
    await auth(makeReq({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.9' }, body: { secret: 'nope' } }), res);
    assert.equal(res.statusCode, 401);
    assert.ok(!res.headers['set-cookie']);
});
