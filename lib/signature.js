import crypto from 'node:crypto';

const HOSTS = {
  PRODUCTION: { api: 'https://api.ebay.com', auth: 'https://api.ebay.com' },
  SANDBOX: { api: 'https://api.sandbox.ebay.com', auth: 'https://api.sandbox.ebay.com' },
};

// Warm lambda invocations reuse these, so a burst of notifications signed with
// the same key costs one token fetch and one public-key fetch.
const publicKeyCache = new Map();
let tokenCache = null;

function hosts() {
  return HOSTS[(process.env.EBAY_ENV || 'PRODUCTION').toUpperCase()] || HOSTS.PRODUCTION;
}

/**
 * Decodes the base64 `x-ebay-signature` header into
 * { alg, kid, signature, digest }.
 */
export function decodeSignatureHeader(header) {
  const parsed = JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
  if (!parsed.kid || !parsed.signature) {
    throw new Error('signature header missing kid or signature');
  }
  return parsed;
}

async function getAppToken() {
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.token;

  const { EBAY_CLIENT_ID, EBAY_CLIENT_SECRET } = process.env;
  const basic = Buffer.from(`${EBAY_CLIENT_ID}:${EBAY_CLIENT_SECRET}`).toString('base64');

  const res = await fetch(`${hosts().auth}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'https://api.ebay.com/oauth/api_scope',
    }),
  });

  if (!res.ok) {
    throw new Error(`token request failed: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  tokenCache = {
    token: json.access_token,
    // Refresh a minute early rather than racing the expiry.
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
  };
  return tokenCache.token;
}

/** Fetches the signing public key for a key id and converts it to PEM. */
async function getPublicKey(kid) {
  if (publicKeyCache.has(kid)) return publicKeyCache.get(kid);

  const token = await getAppToken();
  const res = await fetch(`${hosts().api}/commerce/notification/v1/public_key/${kid}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw new Error(`public key request failed: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  // eBay returns the base64 DER body without PEM armor or line breaks.
  const body = json.key.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '').replace(/\s/g, '');
  const entry = {
    pem: `-----BEGIN PUBLIC KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----\n`,
    digest: json.digest || 'SHA1',
  };

  publicKeyCache.set(kid, entry);
  return entry;
}

/**
 * Verifies that `rawBody` was signed by eBay.
 *
 * Returns { verified: boolean, reason?: string }. Callers should log a failure
 * and still return 2xx — eBay retries non-2xx responses, and a retry will not
 * fix a signature we cannot verify.
 */
export async function verifySignature(rawBody, signatureHeader) {
  if (!process.env.EBAY_CLIENT_ID || !process.env.EBAY_CLIENT_SECRET) {
    return { verified: false, reason: 'skipped: no client credentials configured' };
  }
  if (!signatureHeader) {
    return { verified: false, reason: 'missing x-ebay-signature header' };
  }

  try {
    const { kid, signature } = decodeSignatureHeader(signatureHeader);
    const { pem, digest } = await getPublicKey(kid);

    const verifier = crypto.createVerify(digest.toLowerCase().replace('-', ''));
    verifier.update(rawBody);
    verifier.end();

    const verified = verifier.verify(pem, Buffer.from(signature, 'base64'));
    return verified ? { verified: true } : { verified: false, reason: 'signature mismatch' };
  } catch (err) {
    return { verified: false, reason: `verification error: ${err.message}` };
  }
}
