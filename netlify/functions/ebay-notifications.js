import { handleRequest } from '../../lib/handler.js';

/**
 * Netlify adapter. Deploy path: /.netlify/functions/ebay-notifications
 * (see netlify.toml for the /api/ebay-notifications redirect).
 */
export async function handler(event) {
  const rawBody =
    event.isBase64Encoded && event.body
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body || '';

  const { status, headers, body } = await handleRequest({
    method: event.httpMethod,
    query: event.queryStringParameters || {},
    rawBody,
    headers: event.headers || {},
  });

  return { statusCode: status, headers, body };
}
