#!/usr/bin/env node
/**
 * Sends a challenge code to a deployed endpoint and checks the reply the same
 * way eBay does. Run this before clicking Save in the developer portal.
 *
 *   node scripts/check-endpoint.js <endpoint-url> <verification-token>
 *
 * Falls back to EBAY_ENDPOINT_URL / EBAY_VERIFICATION_TOKEN from the
 * environment when arguments are omitted.
 */
import crypto from 'node:crypto';

const endpoint = process.argv[2] || process.env.EBAY_ENDPOINT_URL;
const token = process.argv[3] || process.env.EBAY_VERIFICATION_TOKEN;

if (!endpoint || !token) {
  console.error('usage: node scripts/check-endpoint.js <endpoint-url> <verification-token>');
  process.exit(1);
}

const problems = [];
if (!endpoint.startsWith('https://')) problems.push('endpoint must use https');
if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) {
  problems.push('token must be 32-80 chars of [A-Za-z0-9_-]');
}
if (problems.length) {
  problems.forEach((p) => console.error(`✗ ${p}`));
  process.exit(1);
}

const challengeCode = crypto.randomUUID();
const expected = crypto
  .createHash('sha256')
  .update(challengeCode)
  .update(token)
  .update(endpoint)
  .digest('hex');

const url = `${endpoint}${endpoint.includes('?') ? '&' : '?'}challenge_code=${challengeCode}`;
const res = await fetch(url);
const text = await res.text();

console.log(`GET ${url}`);
console.log(`→ ${res.status} ${res.headers.get('content-type') || ''}`);
console.log(`→ ${text}`);
console.log('');

if (res.status !== 200) {
  console.error(`✗ expected status 200, got ${res.status}`);
  process.exit(1);
}
if (!(res.headers.get('content-type') || '').includes('application/json')) {
  console.error('✗ Content-Type must be application/json');
  process.exit(1);
}

let actual;
try {
  actual = JSON.parse(text).challengeResponse;
} catch {
  console.error('✗ response body is not JSON');
  process.exit(1);
}

if (actual !== expected) {
  console.error('✗ challengeResponse mismatch');
  console.error(`  expected ${expected}`);
  console.error(`  actual   ${actual}`);
  console.error('');
  console.error('  Almost always a URL or token mismatch: the endpoint hashes its own');
  console.error('  configured EBAY_ENDPOINT_URL, which must equal the URL above exactly.');
  process.exit(1);
}

console.log('✓ challenge response is correct — safe to save in the developer portal');
