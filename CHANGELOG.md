# Changelog

All notable changes to RecoverFlow AI are documented in this file.

## [Unreleased]

### Performance (client bundle boundary)

- Client components and hooks import from the new browser-safe entries `@recoverflow/core/client` and `@recoverflow/agents/client` instead of the workspace barrels, so Prisma, ioredis, BullMQ, auth and Gemini code no longer enter client bundles.
- `agents/scoreRecovery` and `agents/trainModel` import `calculateExpectedValuePaise` and `probabilityToBps` from `core/src/financial` directly, so `core/client` no longer reaches the core barrel.
- Public pages, the 404 page and the login form no longer prefetch `/demo` (`prefetch={false}`).
- Test: `tests/unit/client-bundle-boundary.test.ts` fails on value imports from the barrels in client-reachable web files and on DB, auth or provider modules in the client entry closure.
- `core/quietHours` reuses one `Intl.DateTimeFormat` per timezone instead of constructing one per call, removing about 2,600 constructions from the first `/demo` render; output is unchanged. Test: `tests/unit/quiet-hours-formatter-cache.test.ts`.
- `useRecoveryBatch` computes the development and held-out evaluation reports only when the Evaluation Lab tab is first opened (then keeps them), instead of on the first `/demo` render; the unused `evaluationReport` prop on `AutonomousControlRoom` is removed. Output is unchanged. Test: `tests/unit/use-recovery-batch-deferral.test.ts`.

### Dependency security

- Pinned `next` and `eslint-config-next` to 16.4.6 (from 16.4.3), closing the 7 moderate Next.js advisories reported by `npm audit --omit=dev` (GHSA-mfr8-8qww-v76h and others); `npm audit --omit=dev` now reports 0 vulnerabilities.

### Landing page, SEO and accessibility

- Landing page rewritten in plain language: new hero, a "Ways to evaluate it" list, and a "What is real and what is simulated" table. The decorative glow, counter boxes and closing CTA band were removed. Every row of the table traces to `docs/IMPLEMENTATION_TRUTH_MATRIX.md`, `docs/RELEASE_READINESS.md`, `docs/LIVE_RAZORPAY_EVIDENCE.md` or `SECURITY.md`.
- Shared `SkipLink`, `main#main` landmarks on landing, privacy, terms, demo and login; global focus ring; reduced-motion rule limits animation to one iteration; `.rf-button` loses its glow, `.rf-input` gets a higher-contrast border.
- Text floor of `text-xs` on the public pages; legal pages use the shared `LAST_UPDATED` constant, underlined in-text links, a labelled footer `nav`, and new-tab cues on external links.
- Login: the visible heading is the single `h1`; busy state uses `aria-disabled`; inputs expose required and invalid state and link to the error message.
- SEO: removed the root canonical, keywords and publisher claims; one title and description per page; per-page Open Graph for demo, privacy and terms; icons come only from the file-based `icon`/`apple-icon`; `/trigger` and `/ecommerce` are `noindex`; manifest description toned down; the demo description now states the 80-record adversarial held-out set accurately.
- `/demo` gets a static "About this demo" section and a `role="note"` banner. `?tour=1`, `?judge=1` and `?tamper=1` are unchanged.
- Tests: axe scans (WCAG 2.2 AA) for `/`, `/login`, `/privacy`, `/terms`; unit and e2e checks for metadata, canonical, noindex and text sizes.
- Guided-tour modal (`/demo?tour=1`): `role="dialog"`, `aria-modal`, labelled by its title, focus moves in on open and returns to the opener on close, Escape closes, and a dimming scrim sits behind it.
- Landing: `.rf-button` and `.rf-button-secondary` set `outline-color` explicitly so the focus ring no longer fades in from the dark text colour; trust table stacks into rows under `md` instead of scrolling sideways; header, hero, features, trust and footer share one `max-w-7xl` container; duplicate Source/Privacy/Terms links removed from the trust section.
- Tests: e2e checks for the tour dialog (focus, Escape, restore), the CTA focus ring and the 390px trust table.


### Security fixes

- H1: credential encryption no longer falls back to a hardcoded key or `NEXTAUTH_SECRET`; LIVE/SANDBOX require `ENCRYPTION_KEY` of 32+ characters (added to `.env.example` and `docker-compose.yml`).
- H2: `GET`/`DELETE /api/webhooks/razorpay` return 404 in LIVE/SANDBOX because the shared event store has no merchant attribution.
- M1: `x-recoverflow-sim` / `x-test-bypass` bypass headers now also require DEMO or TEST runtime mode (shared `isTestBypassAllowed`).
- M2: `demo-admin-token` is accepted only in DEMO/TEST; LIVE/SANDBOX without `ADMIN_API_TOKEN` reject.
- M7: merchants created without a webhook secret get a random 32-byte secret instead of `whsec_default`.
- Migration note: credentials encrypted under the old `NEXTAUTH_SECRET` or hardcoded key will not decrypt in LIVE/SANDBOX. Merchants must reconnect their stores, or stored tokens must be re-encrypted with the new key. `ENCRYPTION_KEY` (32+ characters) is now required in LIVE/SANDBOX.

### Security fixes (round 2)

- Shared `getRuntimeMode()` helper in `packages/core/src/runtimeMode.ts` (import-free): trims and upper-cases `RECOVERFLOW_RUNTIME_MODE`, defaults to TEST under `NODE_ENV=test` and DEMO otherwise, and throws on unknown values.
- Shopify OAuth callback: returns 503 when the API secret is unconfigured in durable modes, validates `shop` against a strict `*.myshopify.com` pattern, and requires a previously issued single-use `state` nonce.
- Seed data encryption: demo seed no longer depends on the deployment `ENCRYPTION_KEY` (see round 3).

### Security fixes (round 3)

- Shopify webhooks are tenant-scoped: `orders` looks up carts with `merchant.id`, so another merchant's signed webhook can no longer mark a cart RECOVERED.
- `shopify/checkouts` ignores (200 `{received:true, ignored:true}`) a `cartToken` that already belongs to a different merchant, so its contact data, items and checkout URL cannot be overwritten.
- `shopify/fulfillments` ignores fulfillment or order ids that belong to a different merchant before any write.
- Webhook idempotency keys for orders, fulfillments and checkouts are prefixed with the merchant id.
- All remaining raw `RECOVERFLOW_RUNTIME_MODE` reads (WhatsApp, Resend, voice agent, agent tools, `proxy.ts`, worker and hosted-demo scripts) now use `getRuntimeMode()`, so values such as `' live'` are treated as LIVE and invalid values fail closed (`proxy.ts` keeps its 503).
- Resend email in LIVE/SANDBOX without an API key now returns a failure instead of a simulated success.
- Demo seed data is always encrypted with the fixed demo key (`DEMO_ENCRYPTION_KEY`, exported from `crypto.ts`); a short `ENCRYPTION_KEY` no longer crashes production DEMO at import. Seeded demo tokens no longer decrypt with a custom `ENCRYPTION_KEY`, which falls back to the simulated Shopify path.
- `SECURITY.md` documents that the Shopify OAuth flow is disabled by `proxy.ts` and needs a Redis-backed atomic (`GETDEL`) nonce store before it is enabled.
- RecoveryAgent always uses the code-supplied checkout URL and never returns a model-chosen discount code; messages linking to other hosts fall back to the deterministic template.
- Customer name and merchant guidelines are sanitized (control characters and `<>` stripped, length capped), placed in a delimited untrusted-data block and scanned with `scanPromptSecurity`; a flagged field skips the LLM.
- ConciergeAgent passes the checkout URL and discount code to the financial circuit breaker, also parses `NN%` figures from the reply text, always returns the cart's real checkout URL, and drops discount codes not issued for the cart.
- The recovery queue sends only its own single-use coupon (no model-suggested code, no public `SAVE10` email fallback); the WhatsApp webhook no longer persists a concierge-suggested code.

### Security fixes (round 4)

- Shared `linksStayOnCheckoutHost` in `packages/agents/src/security/link-guard.ts` now also catches bare domains (`evil.com/pay`, `bit.ly/x`) and compares hosts exactly; decimals, prices and versions (`4.5`, `Rs.499`, `v2.0`) are not flagged.
- ConciergeAgent link-checks the reply text and falls back to the deterministic reply on any off-host link. The customer message, conversation history and brand guidelines are sanitized, placed in a delimited untrusted-data block and scanned with `scanPromptSecurity`; a flagged history or guideline skips the LLM.
- ConciergeAgent counts `NN%` only next to a discount word (`100% cotton` is no longer treated as a discount) and escalates to admin whenever the circuit breaker requires human approval.
- Deterministic recovery and concierge templates no longer invent or append discount codes (`SAVE<n>`, `EXCLUSIVE<n>`, `?discount=`); the concierge template offers only the cart's issued `suggestedDiscountCode`, and the queue/sender attach its own single-use coupon.
- `sendWhatsAppCatalogCheckout` and `dispatchVipVoiceRescue` return `CREDENTIALS_UNCONFIGURED` in LIVE/SANDBOX without credentials instead of a simulated success; DEMO still simulates.
- Added tests for fulfillments owned by another merchant and for email-only and phone-only order lookups staying merchant-scoped.

### Security fixes (round 5)

- `sendWhatsAppMessage` and `sendWhatsAppCatalogCheckout` treat the seeded `EAAG_test_token_mock` token as unconfigured in LIVE/SANDBOX and return `CREDENTIALS_UNCONFIGURED`; only DEMO/TEST simulate. Simulated sends can therefore no longer be logged as `DELIVERED` in LIVE/SANDBOX (the delivery status enum has no simulated value, so DEMO/TEST keep `DELIVERED`).
- `linksStayOnCheckoutHost` fails closed on text over 4000 chars and bounds domain labels to 63 chars (a 40k-char `a-a-` input took about 1.4s before).
- Link guard normalizes zero-width characters and the `U+3002`/`U+FF0E`/`U+FF61` dot lookalikes before matching, rejects bare IPv4 links and explicit `javascript:`/`data:` schemes, and ignores a trailing dot and leading `www.` when comparing hosts.
- The LiveChatMonitor demo transcript no longer shows an invented `SAVE15` code or `?discount=` link.

### Security fixes (round 6)

- M9: `getRuntimeMode()` throws `StartupConfigurationError` when `RECOVERFLOW_RUNTIME_MODE` is unset under `NODE_ENV=production`, unless `RECOVERFLOW_ALLOW_ANON_DEMO=true` opts in; `next build` (`NEXT_PHASE=phase-production-build`) is exempt. Vercel and the Dockerfile already set the mode explicitly. Documented in `.env.example`.
- M3: `getClientIp` honours `x-vercel-forwarded-for` / `x-real-ip` / `x-forwarded-for` only when `VERCEL` is set or `TRUSTED_PROXY=true`; otherwise all clients share the `unknown` bucket. Rate limits stay per instance until a Redis store is set via `setRateLimitStore` (`SECURITY.md`, `.env.example`).
- M4: sign-in throttling adds a per-IP counter (30 per 15 min) and keys the email counter on email+IP (10 per 15 min) with a separate global per-email ceiling (50 per 15 min), so a remote attacker cannot lock a victim out alone. LIVE/SANDBOX still require Redis.
- M6: `GET /api/recovery/events` and `/api/recovery/stream` mask customer email, phone and name (and emails/phones inside message bodies) unless the role holds `audit:export`.
- M10: the Razorpay webhook dedupes via `globalIdempotency` (superseded: see the round 8 Razorpay bullet below for the current key and age bound).
- M8: shared `isSafeCheckoutUrl` / `httpsUrlOrNull` (`apps/web/src/lib/checkout-url.ts`): the checkouts webhook replaces a non-https or off-shop `abandoned_checkout_url` with the merchant default, the email template HTML-escapes the checkout URL, and the UI renders the link only for https URLs.
- M5: `readBodyWithLimit` / `readBytesWithLimit` (`apps/web/src/lib/http.ts`) check `content-length`, then cap the stream, and return 413: 1 MB for Shopify (orders, checkouts, fulfillments, GDPR), Razorpay and WhatsApp webhooks, 64 KB for telemetry, 10 MB for voice-clone uploads.
- M7: the pixel tracker skips `type=password` and captures only `type=email` / `type=tel` fields or fields whose autocomplete/name/id hints email or phone; it no longer sniffs arbitrary text for `@` or digits.
- M1: a WhatsApp flow reply no longer marks the cart RECOVERED or claims payment; it sends a neutral acknowledgement (recovery is confirmed only by the Shopify orders webhook).
- M11: Shopify GDPR `customers/data_request` and `shop/redact` respond `{received:true,status:'queued_manual_review'}`, log a warning and write an audit event instead of claiming completion. No data deletion is implemented.

### Security fixes (round 7)

- Shared `unknown` IP bucket: `enforceRateLimit` skips IP-keyed limiting when no client IP is known, and sign-in drops the per-IP and email+IP buckets for `unknown` (only the per-email ceiling applies). In LIVE/SANDBOX, `getClientIp` throws `StartupConfigurationError` when neither `VERCEL` nor `TRUSTED_PROXY=true` is set (DEMO/TEST and `next build` are unaffected). With `TRUSTED_PROXY=true` and no header it now answers `unknown` instead of `127.0.0.1`.
- The Razorpay webhook rate limit now runs after HMAC verification, so unsigned traffic cannot exhaust the budget of genuine events. (No Shopify or WhatsApp webhook route used `enforceRateLimit`.)
- `GET /api/recovery/events` masks suppression identifiers (email/phone) and the cart's customer name inside message text unless the role holds `audit:export`; `/api/recovery/stream` masks the name in message text too. Not done: `cartToken` / `checkoutUrl` query strings are still returned unmasked.
- Razorpay webhook idempotency: the event id is acquired only after the event is validated and mapped, and released if storing it fails, so a rejected event no longer burns its id for 24 hours. The in-memory idempotency store evicts expired entries once it holds 1000. Not done: wiring the idempotency manager to Redis (packages/core has no Redis client).
- `isSafeCheckoutUrl` no longer accepts any `*.myshopify.com` host; only the merchant's own `shopDomain` and `storeUrl` hosts pass. The checkouts webhook passes those instead of the request's shop-domain header.
- `TRUSTED_PROXY_HOPS` (default 1) selects the `x-forwarded-for` entry that many positions from the right; a shorter chain yields no client IP. Proxy requirements documented in `SECURITY.md` and `.env.example`.
- Sign-in throttling counts only failed attempts toward the per-email (50), email+IP (10) and per-IP (30) budgets; successful sign-ins spend nothing. A separate 300 attempts per IP per 15 minutes ceiling covers every attempt. New export `recordLoginFailure`.
- `getRuntimeMode()` treats `window` as a browser only when Node is also absent (`process.versions.node`), so a server library that defines `window` can no longer downgrade LIVE to DEMO. Verified with `npm run build` and the production-server e2e run.
- Operational note: LIVE/SANDBOX deployments off Vercel must now set `TRUSTED_PROXY=true`, or the first request that needs a client IP fails.

### WhatsApp correctness (round 8)

- Admin takeover locks are stored in Postgres (`CartEvent.takeoverUntil`, migration `20260926000000_cart_takeover_until`, not yet applied), so every instance sees them. The `DatabasePort` takeover methods are now async; all callers await them. Apply the migration with `prisma migrate deploy` before deploying.
- The WhatsApp webhook records the real send outcome: failed send -> `FAILED`, real success -> `SENT`, simulated DEMO/TEST send -> `DELIVERED`. Not done: no status-webhook handler updates `SENT` to `DELIVERED`/`READ` yet.
- The WhatsApp webhook dedupes on Meta's message id (tenant-prefixed, acquired after signature verification, released on failure only if nothing was sent) and answers replays with `{status:'duplicate'}`. Message log ids use `crypto.randomUUID()`. The dedupe is per-instance (in-memory; core has no Redis client), so replays landing on another instance are not caught.
- Once a reply has been sent, a later error (for example the outbound message log failing) no longer releases the idempotency key or returns 500: the webhook logs the error and answers 200 so Meta's retry cannot double-reply.
- `/api/chat/takeover` manual messages now log the real result (`FAILED`/`SENT`/`DELIVERED`) through the shared `toDeliveryStatus` (now exported from `@recoverflow/jobs`) and return `messageSent: false` plus an `error` when the send fails, the cart has no phone, or the merchant is missing; the takeover lock is still set. Log ids use `crypto.randomUUID()`. The recovery queue's WhatsApp log uses the same mapping (real send `SENT`, not `DELIVERED`).
- `maxDuration = 30` added to `webhooks/whatsapp` and `razorpay/subscriptions`; the misplaced JSDoc in `auth/shopify/callback` is reattached to `verifyShopifyOAuthHmac`.
- Razorpay subscription network/timeout 502s now return `retryable: false` and advise checking the Razorpay dashboard before retrying (a timed-out call may have created the object; no idempotency key is available).
- `docs/DEPLOYMENT.md`: apply migrations (`npm run db:migrate:deploy`, or the hosted-demo setup script) before promoting a build.
- The per-cart conversation history cache is keyed by merchant and cart and capped at 500 entries. It is still per-instance.

### Quality and reliability (round 8)
- `apps/web` lint script now runs `eslint ../..` (`next lint` was removed in Next 16).
- Console `api()` checks `response.ok` first and parses JSON defensively: non-JSON 5xx/proxy pages and 401/403 give friendly messages instead of a raw `SyntaxError`; JSON `error` messages are preserved.
- Developers page builds the readiness `curl` from `window.location.origin` and the copy button shows "Copied" with a polite live-region announcement.
- Command palette clears its query on every close and closes on backdrop click; the mobile navigation drawer closes on backdrop click.
- Silent `catch` blocks in queue shutdown, the live webhook poll and the ecommerce exit-intent beacon now log a warning.
- Outbound Razorpay subscription notes no longer say "PayBack AI Buildathon"; the root package is renamed `recoverflow-ai`.
- Shopify checkout webhook releases its idempotency key when processing fails, so Shopify retries are processed, and schedules recovery on the id the database returns.
- Razorpay webhook accepts delayed retries (up to 24h): the 5-minute age check is now a 25-hour bound on the signed `created_at`. Dedupe keys on the signed payload `id`, else the SHA-256 of the raw body; the unsigned `x-razorpay-event-id` header is ignored.
- Razorpay dedupe TTL is now the age bound plus one hour (26h, was 24h), so a replay inside the 25h bound is still ignored; a numeric-string `created_at` is coerced before the bound check.
- `docker-compose.yml` console profile sets `TRUSTED_PROXY=true` so SANDBOX sign-in works locally.
- One-time warning when rate limiting is disabled because the client IP is untrusted.
- Provider timeouts: Gemini clients 15 s (SDK `httpOptions.timeout`), WhatsApp and Resend 10 s (`PROVIDER_TIMEOUT` result), Razorpay subscription calls 10 s (existing 502 and `local_fallback` paths).
- `maxDuration = 30` on the AI routes (`ai/diagnose`, `ai/draft-message`, `recovery/tone-preview`, `auth/shopify/callback`).

### Public Site SEO & Header Hardening (2026-11-06)

#### Added
- `/llms.txt` route describing the public pages for AI crawlers.
- WebSite and SoftwareApplication JSON-LD on the landing page (no ratings, reviews or pricing).
- Shared `apps/web/src/lib/site.ts` for site URL, name, description and the `PUBLIC_PAGES` list; the sitemap and `llms.txt` both build from `PUBLIC_PAGES`.
- `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` in the report-only CSP and a `Cross-Origin-Opener-Policy: same-origin-allow-popups` header.

#### Changed
- `robots.ts` now blocks only `/api/`, `/trigger` and `/ecommerce`; it and the root layout use the shared site URL.
- Sitemap lists URLs only, with no request-time or fixed modification date.
- `X-Powered-By` header disabled.

#### Fixed
- JSON-LD serialization now escapes `<` as `\u003c` (the previous replace was a no-op), so structured data cannot close the script tag.

#### Removed
- Unverified `@recoverflow` Twitter creator handle.

#### Verification
- Lint, type-check, 606 unit tests (94 files, including new `tests/unit/public-seo.test.ts`) and the production build passed on 2026-11-08. The updated `preLaunchAudit` e2e spec, browser, Lighthouse and accessibility suites were not run. Set `APP_URL` in production.

### Security Hardening & Zero-State Honesty Release (2026-10-25)

#### Added
- **Route Authorization Engine (`authorizeRequest`)**: Granular RBAC permission checks across all API routes, validating bearer tokens or cookies against the durable session store.
- **Fail-Closed Webhook Verification**: Constant-time signature verification (`crypto.timingSafeEqual`) on Shopify and Razorpay raw request buffers. Added fail-closed 503 rejection on WhatsApp endpoints when app secrets are unconfigured.
- **Tenant Isolation Boundaries**: Webhooks received from unknown shop domains or telephone numbers in `SANDBOX` and `LIVE` modes return HTTP 200 `{ received: true, ignored: true }` without executing writes, sends, or GDPR erasures.
- **Zero-State Metrics & Honest Attribution**: Replaced synthetic padding (`Math.max`, fallback conversions, fabricated GMV) with honest computations derived from real records. Insufficient data returns `null` and renders an explicit "No data yet" state in the UI. Causal lift and gross margin models document assumptions transparently (`REPORT_ATTRIBUTION_CONFIG`).
- **Fail-Closed Subscription Handling**: Upstream Razorpay API failures return HTTP 502 instead of silent local fallbacks. The local simulated path is explicitly restricted to `DEMO`/`TEST` and tagged `simulated: true`.
- **Operator Console Decoupling**: Live chat intervention now authenticates via standard operator session cookies. The `x-admin-token` header is restricted to machine callers with constant-time verification.
- **High-Entropy Secret Enforcement**: Minimum 32-character secret length enforced in durable runtime modes (`SANDBOX`, `LIVE`) with immediate startup failure if unconfigured.
- **Documentation**: Added comprehensive `SECURITY.md` covering threat modeling, authorization flow, anonymous demo semantics, and architectural limitations.

#### Changed
- Universal error response sanitization (`internalErrorResponse`) prevents database error strings and stack traces from leaking to client responses.
- In-memory rate limiting tuned with per-route window quotas and bypass isolation.
