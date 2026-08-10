import { handleRequest } from '../lib/handler.js';

// The signature covers the exact bytes eBay sent, so we opt out of Vercel's
// body parsing and read the stream ourselves.
export const config = { api: { bodyParser: false } };

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  // If a platform tier parsed the body anyway, fall back to re-serializing it.
  // Signature verification may fail on whitespace differences in that case; the
  // notification is still processed.
  const rawBody =
    req.method === 'POST'
      ? req.readableEnded
        ? typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {})
        : await readRawBody(req)
      : '';

  const { status, headers, body } = await handleRequest({
    method: req.method,
    query: req.query || Object.fromEntries(new URL(req.url, 'http://localhost').searchParams),
    rawBody,
    headers: req.headers,
  });

  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.status(status).send(body);
}
