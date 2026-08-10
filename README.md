# eBay Marketplace Account Deletion Endpoint

A serverless endpoint that satisfies eBay's requirement that every active
Developers Program application subscribe to marketplace account
deletion/closure notifications.

One endpoint handles both halves of the flow:

| Request | Purpose |
| --- | --- |
| `GET /api/ebay-notifications?challenge_code=…` | Endpoint validation. Replies with `sha256(challengeCode + verificationToken + endpointUrl)`. |
| `POST /api/ebay-notifications` | The actual deletion notification. Verifies the signature, deletes the user's data, returns 200. |

## Layout

- [lib/handler.js](lib/handler.js) — platform-agnostic core: challenge hashing, config validation, routing
- [lib/signature.js](lib/signature.js) — `x-ebay-signature` verification (app token + cached public keys)
- [lib/deleteUserData.js](lib/deleteUserData.js) — **the part you implement**: erase the user's data
- [api/ebay-notifications.js](api/ebay-notifications.js) — Vercel adapter
- [netlify/functions/ebay-notifications.js](netlify/functions/ebay-notifications.js) — Netlify adapter
- [scripts/check-endpoint.js](scripts/check-endpoint.js) — validates a deployed endpoint the way eBay will

## Setup

**1. Generate a verification token** (32–80 chars, `[A-Za-z0-9_-]` only):

```bash
npm run token
```

**2. Deploy.** Vercel:

```bash
npx vercel deploy --prod
```

Netlify picks up [netlify.toml](netlify.toml) and serves the same
`/api/ebay-notifications` path.

**3. Set environment variables** in your host's dashboard (see
[.env.example](.env.example)):

| Variable | Required | Notes |
| --- | --- | --- |
| `EBAY_VERIFICATION_TOKEN` | yes | The token from step 1 |
| `EBAY_ENDPOINT_URL` | yes | Your deployed URL, **exactly** as registered with eBay |
| `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET` | recommended | Enables signature verification |
| `EBAY_ENV` | no | `PRODUCTION` (default) or `SANDBOX` |

Redeploy after setting them so the function picks them up.

**4. Verify before registering:**

```bash
npm run check -- https://your-app.vercel.app/api/ebay-notifications <your-token>
```

This sends a random challenge code and checks the reply's status, content type,
and hash. Fix any failure here first — eBay's Save button gives far less detail.

**5. Register with eBay.** Developer account → Application Keys → **Notifications**
next to your App ID → **Marketplace Account Deletion**:

1. Enter an alert email address, click its **Save**.
2. Enter the Notification Endpoint URL and the verification token.
3. Click **Save** — eBay immediately sends the challenge code. A successful
   response saves the subscription.
4. Click **Send Test Notification** to confirm the `POST` path.

**6. Implement deletion.** Fill in
[lib/deleteUserData.js](lib/deleteUserData.js) — everything above it is
plumbing; that function is what the requirement is actually about.

## Behavior notes

- **The endpoint URL is hashed.** `EBAY_ENDPOINT_URL` must match the registered
  URL character for character — scheme, host, path, trailing slash. A mismatch
  produces a valid-looking hash that eBay rejects, and it's the most common
  cause of failed validation.
- **Notifications are acknowledged even when processing fails.** eBay retries
  any non-2xx response, and a replay would hit the same failure, so errors are
  logged and the request is still answered 200. Anything fallible in
  `deleteUserData` should be queued for your own retry.
- **Unverified signatures are logged, not rejected**, for the same reason. If
  your threat model calls for rejecting them, return a non-2xx from
  `handleNotification` in [lib/handler.js](lib/handler.js) when
  `verified === false`.
- **Missing config returns 500,** so a half-configured deploy fails loudly
  during setup rather than silently accepting deletion notices it can't honor.

## Tests

```bash
npm test
```

Runs the core handler in-process — no deploy or network needed.
