/**
 * PayBack AI — Razorpay Webhook Ingestion Endpoint.
 *
 * Route: POST /api/webhooks/razorpay
 * Route: GET /api/webhooks/razorpay
 * Route: DELETE /api/webhooks/razorpay
 *
 * Accepts real and test-mode webhook events from Razorpay, validates cryptographic
 * HMAC SHA-256 signatures, transforms payloads into the engine's canonical schema,
 * and registers them in the live cohort queue.
 */

import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  getRuntimeMode,
  globalIdempotency,
  verifyRazorpayWebhookSignature,
  mapRazorpayWebhookToFailedPayment,
  type RazorpayWebhookPayload,
  liveWebhookStore,
  db,
} from '@recoverflow/core';
import { enforceRateLimit } from '@/lib/apiGuards';
import { authorizeRequest, isAnonymousDemoEnabled } from '@/lib/routeAuth';
import { internalErrorResponse, readBodyWithLimit, WEBHOOK_MAX_BYTES } from '@/lib/http';

const MAX_EVENT_AGE_MS = 25 * 60 * 60 * 1000;
// Dedupe must outlive the age bound, or an event replayed just inside the bound is processed twice.
const DEDUPE_TTL_SECONDS = Math.ceil(MAX_EVENT_AGE_MS / 1000) + 3600;

// A PENDING WebhookEvent older than this is treated as an attempt that died mid-flight.
const PENDING_LEASE_MS = 60 * 1000;

const SUPPORTED_EVENTS = new Set([
  'payment.failed',
  'payment.authorized',
  'payment.captured',
  'subscription.halted',
  'subscription.cancelled',
  'subscription.paused',
  'subscription.resumed',
]);

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

// Events in the process-global store carry no merchant attribution, so reading or clearing
// them is refused in durable modes (LIVE/SANDBOX) to avoid cross-tenant exposure.
function refuseInDurableMode(): NextResponse | null {
  const mode = getRuntimeMode();
  return mode === 'LIVE' || mode === 'SANDBOX' ? NextResponse.json({ error: 'Not found' }, { status: 404 }) : null;
}

export async function POST(req: NextRequest) {
  try {
    const bodyRead = await readBodyWithLimit(req, WEBHOOK_MAX_BYTES);
    if (!bodyRead.ok) return bodyRead.response;
    const rawBody = bodyRead.text;
    const signature = req.headers.get('x-razorpay-signature');
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

    // 1. Signature Verification
    if (signature) {
      if (!secret) {
        return NextResponse.json(
          { error: 'Service Unavailable: Webhook verification secret unconfigured' },
          { status: 503 }
        );
      }
      const verification = verifyRazorpayWebhookSignature(rawBody, signature, secret);
      if (!verification.valid) {
        console.warn(`[Razorpay Webhook] Signature verification rejected.`);
        return NextResponse.json(
          { error: 'Unauthorized' },
          { status: 401 }
        );
      }
      console.log(`[Razorpay Webhook] Signature verified: VALID (HMAC-SHA256).`);
    } else {
      // Signature header absent: fail closed unless anonymous demo is explicitly enabled
      if (!isAnonymousDemoEnabled()) {
        return NextResponse.json(
          { error: 'Unauthorized: Webhook signature required' },
          { status: 401 }
        );
      }
      console.log(`[Razorpay Webhook] Unsigned event accepted in demo mode.`);
    }

    // Limit only after authentication so unsigned traffic cannot exhaust the budget of genuine events.
    const rateLimitRes = await enforceRateLimit(req, 60, 60000);
    if (rateLimitRes) return rateLimitRes;

    // 2. Parse JSON Payload
    let payload: RazorpayWebhookPayload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON payload structure' },
        { status: 400 }
      );
    }

    if (!payload || typeof payload !== 'object' || !payload.event) {
      return NextResponse.json(
        { error: 'Invalid webhook payload: missing event' },
        { status: 400 }
      );
    }

    // Razorpay retries for up to 24h, so bound the signed timestamp at 25h; replays inside that are caught by the dedupe below.
    const createdAt = Number((payload as { created_at?: unknown }).created_at);
    if (Number.isFinite(createdAt) && Date.now() - createdAt * 1000 > MAX_EVENT_AGE_MS) {
      return NextResponse.json({ error: 'Webhook event is too old' }, { status: 400 });
    }
    console.log(`[Razorpay Webhook] Processing event: '${payload.event}'`);

    // 3. Strict allowlist of supported recovery events
    if (!SUPPORTED_EVENTS.has(payload.event)) {
      return NextResponse.json(
        { error: `Unsupported or unknown webhook event: '${payload.event}'` },
        { status: 400 }
      );
    }

    const countBefore = liveWebhookStore.getCount();

    // 4. Map to Canonical FailedPayment Schema
    const failedPayment = mapRazorpayWebhookToFailedPayment(payload);

    // Acquire only once the event is validated and mapped; release on failure so a retry is not burned for 24h.
    // Key from signed content only: the x-razorpay-event-id header is outside the HMAC and replayable.
    const payloadId = (payload as { id?: unknown }).id;
    const eventId = typeof payloadId === 'string' && payloadId.length > 0
      ? payloadId
      : crypto.createHash('sha256').update(rawBody).digest('hex');
    const idempotencyKey = `razorpay:event:${eventId}`;
    if (!(await globalIdempotency.acquire(idempotencyKey, DEDUPE_TTL_SECONDS))) {
      return NextResponse.json({ status: 'ignored', reason: 'Event already processed' }, { status: 200 });
    }

    // Durable dedupe: the unique index on WebhookEvent.idempotencyKey survives restarts and
    // other instances, which the Redis/memory key above does not. The header id is stored for tracing only.
    let webhookRecordId: string;
    try {
      const record = await db.createWebhookEvent({
        provider: 'RAZORPAY',
        eventType: payload.event,
        providerEventId: req.headers.get('x-razorpay-event-id')?.slice(0, 128) || undefined,
        externalId: failedPayment.payment_id,
        idempotencyKey,
        payloadHash: crypto.createHash('sha256').update(rawBody).digest('hex'),
        rawPayload: payload as unknown as Record<string, unknown>,
        signatureValid: Boolean(signature),
      });
      webhookRecordId = record.id;
    } catch (err) {
      if (!isUniqueViolation(err)) {
        globalIdempotency.release(idempotencyKey);
        throw err;
      }
      // A row exists. Only a PROCESSED one is a true duplicate: a FAILED row, or a PENDING row
      // left by a crash past the lease, must be reprocessed or Razorpay's retry is lost for good.
      const existing = await db.getWebhookEvent('RAZORPAY', idempotencyKey);
      const stalePending = existing?.status === 'PENDING'
        && Date.now() - new Date(existing.receivedAt).getTime() > PENDING_LEASE_MS;
      if (!existing || !(existing.status === 'FAILED' || stalePending)) {
        return NextResponse.json({ status: 'ignored', reason: 'Event already processed' }, { status: 200 });
      }
      webhookRecordId = existing.id;
    }

    // 5. Save to In-Memory Live Cohort Store
    try {
      liveWebhookStore.addEvent(failedPayment);
    } catch (err) {
      globalIdempotency.release(idempotencyKey);
      await db.markWebhookEventProcessed(webhookRecordId, 'FAILED', 'live store append failed').catch(() => {});
      throw err;
    }
    await db.markWebhookEventProcessed(webhookRecordId, 'PROCESSED').catch((err) => {
      console.warn('[Razorpay Webhook] Could not mark event processed:', err);
    });
    const countAfter = liveWebhookStore.getCount();

    console.log(
      `[Razorpay Webhook] Appended event to store. ID: ${failedPayment.payment_id}, Event: ${payload.event}, Category: ${failedPayment.failure_category}, Events count: ${countBefore} -> ${countAfter}`
    );

    return NextResponse.json({
      success: true,
      event: payload.event,
      paymentId: failedPayment.payment_id,
      amountPaise: failedPayment.amount,
      failureCategory: failedPayment.failure_category,
      invoiceTier: failedPayment.invoice_value_tier,
      totalLiveEvents: countAfter,
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return internalErrorResponse('webhooks/razorpay', err, 'Failed to process Razorpay webhook');
  }
}

export async function GET(req: NextRequest) {
  try {
    const refused = refuseInDurableMode();
    if (refused) return refused;
    
    const authRes = await authorizeRequest(req, 'audit:view', { allowAnonymousDemo: true });
    if (!authRes.authorized) return authRes.response;

    const events = liveWebhookStore.getEvents();
    return NextResponse.json({
      status: 'connected',
      adapter: 'razorpay_test_mode',
      webhookEndpoint: '/api/webhooks/razorpay',
      count: events.length,
      payments: events,
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return internalErrorResponse('webhooks/razorpay:get', err, 'Failed to retrieve webhook events');
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const refused = refuseInDurableMode();
    if (refused) return refused;

    const authRes = await authorizeRequest(req, 'recovery:execute', { allowAnonymousDemo: true });
    if (!authRes.authorized) return authRes.response;

    liveWebhookStore.clear();
    return NextResponse.json({
      success: true,
      message: 'Live test-mode webhook queue cleared.',
      count: 0,
    });
  } catch (err: unknown) {
    return internalErrorResponse('webhooks/razorpay:delete', err, 'Failed to clear webhook queue');
  }
}
