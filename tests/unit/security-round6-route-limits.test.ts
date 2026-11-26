import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as razorpay } from '../../apps/web/src/app/api/webhooks/razorpay/route';
import { POST as orders } from '../../apps/web/src/app/api/webhooks/shopify/orders/route';
import { POST as checkouts } from '../../apps/web/src/app/api/webhooks/shopify/checkouts/route';
import { POST as fulfillments } from '../../apps/web/src/app/api/webhooks/shopify/fulfillments/route';
import { POST as gdpr } from '../../apps/web/src/app/api/webhooks/shopify/gdpr/route';
import { POST as whatsapp } from '../../apps/web/src/app/api/webhooks/whatsapp/route';
import { POST as telemetry } from '../../apps/web/src/app/api/v1/telemetry/intent/route';

const big = (bytes: number) =>
  new NextRequest('http://localhost:3000/api/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(bytes) });

describe('M5: oversized bodies get 413 before HMAC or parsing', () => {
  const MB = 1024 * 1024;
  it.each([
    ['razorpay', razorpay],
    ['shopify orders', orders],
    ['shopify checkouts', checkouts],
    ['shopify fulfillments', fulfillments],
    ['shopify gdpr', gdpr],
    ['whatsapp', whatsapp],
  ] as const)('%s rejects > 1 MB', async (_name, handler) => {
    const res = await handler(big(MB + 1));
    expect(res.status).toBe(413);
  });

  it('telemetry rejects > 64 KB', async () => {
    const res = await telemetry(big(64 * 1024 + 1));
    expect(res.status).toBe(413);
  });
});

import { beforeEach, afterEach, vi } from 'vitest';
import { db } from '../../packages/core/src/db';
import { POST as login } from '../../apps/web/src/app/api/auth/session/route';
import { POST as voiceClone } from '../../apps/web/src/app/api/merchant/voice-clone/route';

describe('M5: voice-clone caps uploads at 10 MB', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    db.clear?.();
    db.seedDefaults?.();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function upload(bytes: number) {
    const loginRes = await login(new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST', headers: { origin: 'http://localhost:3000' }, body: JSON.stringify({ method: 'demo', role: 'ADMIN' }),
    }));
    const token = loginRes.headers.get('set-cookie')!.split(';')[0].replace('recoverflow_session=', '');
    const form = new FormData();
    form.set('audio', new File([new Uint8Array(bytes)], 'a.wav'));
    return voiceClone(new NextRequest('http://localhost:3000/api/merchant/voice-clone', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, origin: 'http://localhost:3000' }, body: form,
    }));
  }

  it('returns 413 for a 10 MB + 1 KB file', async () => {
    expect((await upload(10 * 1024 * 1024 + 1024)).status).toBe(413);
  });

  it('accepts a small file', async () => {
    expect((await upload(1024)).status).toBe(200);
  });
});
