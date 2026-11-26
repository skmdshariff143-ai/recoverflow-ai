import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { liveWebhookStore } from '@recoverflow/core';
import { POST } from '../../apps/web/src/app/api/webhooks/razorpay/route';

const SECRET = 'rzp_whsec_round6_secret_key_12345';

function signed(eventId: string | null, extra: Record<string, unknown> = {}, bodyKey: string | null = eventId) {
  const body = JSON.stringify({
    entity: 'event',
    event: 'payment.failed',
    payload: { payment: { entity: { id: `pay_${bodyKey ?? 'x'}`, amount: 50000, currency: 'INR', status: 'failed', error_code: 'BAD_REQUEST_ERROR', error_description: 'insufficient funds' } } },
    ...extra,
  });
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-razorpay-signature': crypto.createHmac('sha256', SECRET).update(body, 'utf8').digest('hex'),
  };
  if (eventId) headers['x-razorpay-event-id'] = eventId;
  return new NextRequest('http://localhost:3000/api/webhooks/razorpay', { method: 'POST', headers, body });
}

describe('M10: razorpay webhook replay protection', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', SECRET);
    liveWebhookStore.clear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('processes a signed event once and ignores its replay', async () => {
    const id = `evt_${crypto.randomUUID()}`;
    const first = await POST(signed(id));
    expect(first.status).toBe(200);
    expect(liveWebhookStore.getCount()).toBe(1);

    const replay = await POST(signed(id));
    expect(replay.status).toBe(200);
    expect((await replay.json()).status).toBe('ignored');
    expect(liveWebhookStore.getCount()).toBe(1);
  });

  it('accepts a signed delayed retry (Razorpay retries for up to 24h); replay is stopped by the signed-content dedupe', async () => {
    const delayed = Math.floor(Date.now() / 1000) - 6 * 60 * 60;
    const res = await POST(signed(`evt_${crypto.randomUUID()}`, { created_at: delayed }));
    expect(res.status).toBe(200);
    expect(liveWebhookStore.getCount()).toBe(1);
  });

  it('ignores a replay of the same signed body with a different event-id header', async () => {
    const extra = { created_at: Math.floor(Date.now() / 1000), id: `evt_${crypto.randomUUID()}` };
    expect((await POST(signed('hdr_a', extra, 'same'))).status).toBe(200);
    const replay = await POST(signed('hdr_b', extra, 'same'));
    expect((await replay.json()).status).toBe('ignored');
    expect(liveWebhookStore.getCount()).toBe(1);
  });

  it('ignores a replay of the same signed body with no event-id header', async () => {
    const extra = { created_at: Math.floor(Date.now() / 1000) };
    expect((await POST(signed('hdr_c', extra, 'same'))).status).toBe(200);
    const replay = await POST(signed(null, extra, 'same'));
    expect((await replay.json()).status).toBe('ignored');
    expect(liveWebhookStore.getCount()).toBe(1);
  });

  it('still ignores a replay 24.5h after first processing (dedupe outlives the age bound)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const extra = { created_at: Math.floor(Date.now() / 1000) };
      expect((await POST(signed('hdr_ttl', extra, 'ttl'))).status).toBe(200);
      vi.setSystemTime(Date.now() + 24.5 * 3600 * 1000);
      const replay = await POST(signed('hdr_ttl', extra, 'ttl'));
      expect((await replay.json()).status).toBe('ignored');
      expect(liveWebhookStore.getCount()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a numeric-string created_at older than 25 hours', async () => {
    const old = String(Math.floor(Date.now() / 1000) - 26 * 3600);
    expect((await POST(signed('hdr_str', { created_at: old }))).status).toBe(400);
  });

  it('rejects a created_at older than 25 hours', async () => {
    const res = await POST(signed('hdr_old', { created_at: Math.floor(Date.now() / 1000) - 26 * 3600 }));
    expect(res.status).toBe(400);
    expect(liveWebhookStore.getCount()).toBe(0);
  });

  it('accepts a fresh created_at', async () => {
    const res = await POST(signed(`evt_${crypto.randomUUID()}`, { created_at: Math.floor(Date.now() / 1000) }));
    expect(res.status).toBe(200);
  });
});
