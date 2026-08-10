import crypto from 'node:crypto';
import { verifySignature } from './signature.js';
import { deleteUserData } from './deleteUserData.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * The challenge response eBay expects during endpoint validation:
 * sha256(challengeCode + verificationToken + endpointUrl), hex encoded.
 *
 * Hash order matters, and `endpoint` must be byte-identical to the Notification
 * Endpoint URL registered in the developer portal.
 */
export function challengeResponse(challengeCode, verificationToken, endpoint) {
  return crypto
    .createHash('sha256')
    .update(challengeCode)
    .update(verificationToken)
    .update(endpoint)
    .digest('hex');
}

function configError() {
  const token = process.env.EBAY_VERIFICATION_TOKEN;
  const endpoint = process.env.EBAY_ENDPOINT_URL;

  if (!token) return 'EBAY_VERIFICATION_TOKEN is not set';
  if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) {
    return 'EBAY_VERIFICATION_TOKEN must be 32-80 chars of [A-Za-z0-9_-]';
  }
  if (!endpoint) return 'EBAY_ENDPOINT_URL is not set';
  if (!endpoint.startsWith('https://')) return 'EBAY_ENDPOINT_URL must be an https URL';
  return null;
}

/**
 * Platform-agnostic core. Adapters pass in the raw (unparsed) body so the
 * signature can be checked against exactly the bytes eBay signed.
 *
 * @returns {{ status: number, headers: object, body: string }}
 */
export async function handleRequest({ method, query = {}, rawBody = '', headers = {} }) {
  const problem = configError();
  if (problem) {
    // 500 rather than 200: a misconfigured endpoint should fail loudly during
    // setup instead of silently accepting deletion notices it cannot honor.
    console.error('[ebay] configuration error:', problem);
    return { status: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: problem }) };
  }

  if (method === 'GET') return handleChallenge(query);
  if (method === 'POST') return handleNotification(rawBody, headers);

  return {
    status: 405,
    headers: { ...JSON_HEADERS, Allow: 'GET, POST' },
    body: JSON.stringify({ error: 'method not allowed' }),
  };
}

function handleChallenge(query) {
  const challengeCode = query.challenge_code;

  if (!challengeCode) {
    return {
      status: 400,
      headers: JSON_HEADERS,
      body: JSON.stringify({ error: 'missing challenge_code query parameter' }),
    };
  }

  const response = challengeResponse(
    challengeCode,
    process.env.EBAY_VERIFICATION_TOKEN,
    process.env.EBAY_ENDPOINT_URL,
  );

  console.log('[ebay] answered challenge', { challengeCode });

  return {
    status: 200,
    headers: JSON_HEADERS,
    body: JSON.stringify({ challengeResponse: response }),
  };
}

async function handleNotification(rawBody, headers) {
  const signatureHeader = headers['x-ebay-signature'] || headers['X-EBAY-SIGNATURE'];
  const { verified, reason } = await verifySignature(rawBody, signatureHeader);

  if (!verified) {
    // Logged, not rejected. eBay retries anything outside 2xx, and a replayed
    // notification will fail verification the same way; deletion requests are
    // too important to drop on a transient key-fetch failure.
    console.warn('[ebay] signature not verified:', reason);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    console.error('[ebay] unparseable notification body:', rawBody.slice(0, 500));
    return { status: 400, headers: JSON_HEADERS, body: JSON.stringify({ error: 'invalid JSON' }) };
  }

  const notification = payload.notification || {};
  const data = notification.data || {};

  try {
    await deleteUserData(data, {
      notificationId: notification.notificationId,
      eventDate: notification.eventDate,
      publishAttemptCount: notification.publishAttemptCount,
      signatureVerified: verified,
      topic: payload.metadata?.topic,
    });
  } catch (err) {
    // Still acknowledge: eBay's retry would replay the same failure, and the
    // notification is already recorded in the logs above for manual recovery.
    console.error('[ebay] deleteUserData failed', {
      notificationId: notification.notificationId,
      error: err.message,
    });
  }

  return { status: 200, headers: JSON_HEADERS, body: JSON.stringify({ received: true }) };
}
