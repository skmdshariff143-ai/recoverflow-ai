import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { globalIdempotency, liveWebhookStore } from '@recoverflow/core';
import { POST } from '../../apps/web/src/app/api/webhooks/razorpay/route';

const SECRET = 'rzp_whsec_round7_secret_key_12345';

function signed(eventId: string, event = 'payment.failed', secret = SECRET) {
  const body = JSON.stringify({
    entity: 'event',
    event,
    payload: { payment: { entity: { id: `pay_${eventId}`, amount: 50000, currency: 'INR', status: 'failed', error_code: 'BAD_REQUEST_ERROR', error_description: 'insufficient funds' } } },
  });
  return new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.9',
      'x-razorpay-event-id': eventId,
      'x-razorpay-signature': crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex'),
    },
    body,
  });
}

describe('round 7: razorpay webhook idempotency and rate limiting', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', SECRET);
    vi.stubEnv('TRUSTED_PROXY', 'true');
    liveWebhookStore.clear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('a rejected (unsupported) event does not burn its event id', async () => {
    const id = `evt_${crypto.randomUUID()}`;
    expect((await POST(signed(id, 'payment.unknown'))).status).toBe(400);
    expect(await globalIdempotency.acquire(`razorpay:event:${id}`, 60)).toBe(true);
    globalIdempotency.release(`razorpay:event:${id}`);
  });

  it('a processed event is still ignored on replay', async () => {
    const id = `evt_${crypto.randomUUID()}`;
    expect((await POST(signed(id))).status).toBe(200);
    expect((await (await POST(signed(id))).json()).status).toBe('ignored');
  });

  it('badly signed floods do not exhaust the rate limit of genuine events', async () => {
    for (let i = 0; i < 70; i++) expect((await POST(signed(`evt_junk_${i}`, 'payment.failed', 'wrong-secret'))).status).toBe(401);
    expect((await POST(signed(`evt_${crypto.randomUUID()}`))).status).toBe(200);
  });
});
