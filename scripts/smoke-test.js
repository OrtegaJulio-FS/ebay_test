#!/usr/bin/env node
/** Exercises the core handler in-process — no deploy, no network. */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleRequest, challengeResponse } from '../lib/handler.js';

process.env.EBAY_VERIFICATION_TOKEN = 'a'.repeat(40);
process.env.EBAY_ENDPOINT_URL = 'https://example.com/api/ebay-notifications';
delete process.env.EBAY_CLIENT_ID;
delete process.env.EBAY_CLIENT_SECRET;

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('challenge response matches eBay\'s documented hash order', async () => {
  const res = await handleRequest({ method: 'GET', query: { challenge_code: 'abc-123' } });
  const expected = crypto
    .createHash('sha256')
    .update('abc-123')
    .update(process.env.EBAY_VERIFICATION_TOKEN)
    .update(process.env.EBAY_ENDPOINT_URL)
    .digest('hex');

  assert.equal(res.status, 200);
  assert.equal(res.headers['Content-Type'], 'application/json');
  assert.equal(JSON.parse(res.body).challengeResponse, expected);
  assert.equal(challengeResponse('abc-123', process.env.EBAY_VERIFICATION_TOKEN, process.env.EBAY_ENDPOINT_URL), expected);
});

test('missing challenge_code is a 400', async () => {
  const res = await handleRequest({ method: 'GET', query: {} });
  assert.equal(res.status, 400);
});

test('deletion notification is acknowledged with 200', async () => {
  const body = JSON.stringify({
    metadata: { topic: 'MARKETPLACE_ACCOUNT_DELETION' },
    notification: {
      notificationId: 'n-1',
      eventDate: '2026-08-10T12:00:00.000Z',
      publishAttemptCount: 1,
      data: { username: 'test_user', userId: 'ma8vp1jySJIS', eiasToken: 'nY+sHZ2P' },
    },
  });

  const res = await handleRequest({ method: 'POST', rawBody: body, headers: {} });
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body), { received: true });
});

test('malformed body is a 400', async () => {
  const res = await handleRequest({ method: 'POST', rawBody: 'not json', headers: {} });
  assert.equal(res.status, 400);
});

test('other methods are a 405', async () => {
  const res = await handleRequest({ method: 'DELETE' });
  assert.equal(res.status, 405);
  assert.equal(res.headers.Allow, 'GET, POST');
});

test('a bad verification token fails config validation', async () => {
  const good = process.env.EBAY_VERIFICATION_TOKEN;
  process.env.EBAY_VERIFICATION_TOKEN = 'too-short';
  const res = await handleRequest({ method: 'GET', query: { challenge_code: 'x' } });
  process.env.EBAY_VERIFICATION_TOKEN = good;
  assert.equal(res.status, 500);
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`✗ ${name}\n  ${err.message}`);
  }
}

console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
