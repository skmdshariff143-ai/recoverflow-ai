import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { liveWebhookStore, globalIdempotency, db } from '@recoverflow/core';
import { POST as razorpayWebhook } from '../../apps/web/src/app/api/webhooks/razorpay/route';
import { POST as liveTrigger } from '../../apps/web/src/app/api/live-trigger/route';
import { proxy } from '../../apps/web/src/proxy';
import { checkTriggerAccess } from '../../apps/web/src/lib/triggerGate';
import { computeAuditEventHash, verifyAuditChain, AUDIT_GENESIS_HASH, type AuditChainFields } from '../../packages/core/src/auditChain';

const SECRET = 'rzp_whsec_hardening_pass_secret_123';
const ADMIN = 'admin-trigger-secret-for-unit-tests-0123456789';

function webhookRequest(body: string, signature: string, eventId = `evt_${crypto.randomUUID()}`) {
  return new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature, 'x-razorpay-event-id': eventId },
    body,
  });
}

function failedPaymentBody(paymentId = `pay_${crypto.randomUUID().slice(0, 12)}`) {
  return JSON.stringify({
    entity: 'event',
    event: 'payment.failed',
    created_at: Math.floor(Date.now() / 1000),
    payload: { payment: { entity: { id: paymentId, amount: 50000, currency: 'INR', status: 'failed', error_code: 'BAD_REQUEST_ERROR', error_description: 'insufficient funds' } } },
  });
}

const sign = (body: string, key = SECRET) => crypto.createHmac('sha256', key).update(body, 'utf8').digest('hex');

describe('Razorpay webhook: idempotency and signature', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', SECRET);
    liveWebhookStore.clear();
    globalIdempotency.clear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('(a) a duplicate delivery returns 200 without ingesting the event twice', async () => {
    const body = failedPaymentBody();
    const first = await razorpayWebhook(webhookRequest(body, sign(body)));
    expect(first.status).toBe(200);
    expect(liveWebhookStore.getCount()).toBe(1);

    const dup = await razorpayWebhook(webhookRequest(body, sign(body)));
    expect(dup.status).toBe(200);
    expect((await dup.json()).status).toBe('ignored');
    expect(liveWebhookStore.getCount()).toBe(1);
  });

  it('(a) the DB unique key still blocks a replay after the Redis/memory dedupe is lost (restart)', async () => {
    const body = failedPaymentBody();
    expect((await razorpayWebhook(webhookRequest(body, sign(body)))).status).toBe(200);
    globalIdempotency.clear(); // simulates a process restart or a different instance
    const replay = await razorpayWebhook(webhookRequest(body, sign(body)));
    expect(replay.status).toBe(200);
    expect((await replay.json()).status).toBe('ignored');
    expect(liveWebhookStore.getCount()).toBe(1);
  });

  it('(a) records the event in WebhookEvent with PROCESSED status', async () => {
    const body = failedPaymentBody();
    const eventId = `evt_${crypto.randomUUID()}`;
    await razorpayWebhook(webhookRequest(body, sign(body), eventId));
    const rec = await db.getWebhookEvent('RAZORPAY', eventId);
    expect(rec?.status).toBe('PROCESSED');
    expect(rec?.signatureValid).toBe(true);
  });

  it('(a) reprocesses a retry when the first attempt failed after the DB insert', async () => {
    const body = failedPaymentBody();
    const spy = vi.spyOn(liveWebhookStore, 'addEvent').mockImplementationOnce(() => { throw new Error('store down'); });
    try {
      expect((await razorpayWebhook(webhookRequest(body, sign(body)))).status).toBe(500);
      const retry = await razorpayWebhook(webhookRequest(body, sign(body)));
      expect(retry.status).toBe(200);
      expect((await retry.json()).success).toBe(true);
      expect(liveWebhookStore.getCount()).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  const keyFor = (body: string) => `razorpay:event:${crypto.createHash('sha256').update(body).digest('hex')}`;
  const pendingRow = (body: string) => db.createWebhookEvent({ provider: 'RAZORPAY', eventType: 'payment.failed', idempotencyKey: keyFor(body), rawPayload: {} });

  it('(a) reprocesses a PENDING row left by a crash once the lease has passed', async () => {
    const body = failedPaymentBody();
    const row = await pendingRow(body);
    row.receivedAt = new Date(Date.now() - 5 * 60 * 1000);
    const res = await razorpayWebhook(webhookRequest(body, sign(body)));
    expect((await res.json()).success).toBe(true);
    expect(liveWebhookStore.getCount()).toBe(1);
    expect((await db.getWebhookEvent('RAZORPAY', keyFor(body)))?.status).toBe('PROCESSED');
  });

  it('(a) ignores a fresh PENDING row (another instance is still on it)', async () => {
    const body = failedPaymentBody();
    await pendingRow(body);
    const res = await razorpayWebhook(webhookRequest(body, sign(body)));
    expect((await res.json()).status).toBe('ignored');
    expect(liveWebhookStore.getCount()).toBe(0);
  });

  it('(b) rejects an invalid HMAC signature with 401 and ingests nothing', async () => {
    const body = failedPaymentBody();
    const res = await razorpayWebhook(webhookRequest(body, sign(body, 'wrong-secret')));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(liveWebhookStore.getCount()).toBe(0);
  });

  it('(b) rejects a valid signature over a different body', async () => {
    const signedBody = failedPaymentBody();
    const res = await razorpayWebhook(webhookRequest(failedPaymentBody(), sign(signedBody)));
    expect(res.status).toBe(401);
    expect(liveWebhookStore.getCount()).toBe(0);
  });

  it('(b) rejects a signature of the wrong length without throwing', async () => {
    const body = failedPaymentBody();
    const res = await razorpayWebhook(webhookRequest(body, 'abc'));
    expect(res.status).toBe(401);
  });
});

describe('/trigger lockdown in production', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'DEMO');
    vi.stubEnv('RECOVERFLOW_ALLOW_ANON_DEMO', 'true');
    vi.stubEnv('AUTH_SECRET', 'unit-test-auth-secret-min-32-chars-long-xyz');
  });
  afterEach(() => vi.unstubAllEnvs());

  const req = (path: string, auth?: string, method = 'GET') =>
    new NextRequest(`http://localhost:3000${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify({ amountRupees: 1499 }) } : {}),
    });

  it('(c) returns 404 for /trigger and /api/live-trigger without the admin token', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TRIGGER_SECRET', ADMIN);
    expect(proxy(req('/trigger')).status).toBe(404);
    expect(proxy(req('/api/live-trigger', undefined, 'POST')).status).toBe(404);
    expect((await liveTrigger(req('/api/live-trigger', undefined, 'POST'))).status).toBe(404);
  });

  it('(c) returns 404 with a wrong token', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TRIGGER_SECRET', ADMIN);
    expect(proxy(req('/trigger', `Bearer ${ADMIN}x`)).status).toBe(404);
    expect((await liveTrigger(req('/api/live-trigger', 'Bearer nope', 'POST'))).status).toBe(404);
  });

  it('(c) stays closed in production when ADMIN_TRIGGER_SECRET is unset, even with an empty bearer', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TRIGGER_SECRET', '');
    expect(checkTriggerAccess(req('/trigger', 'Bearer '))).toBe('denied');
    expect(proxy(req('/trigger', 'Bearer ')).status).toBe(404);
  });

  it('(c) an encoded path cannot skip the gate', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TRIGGER_SECRET', ADMIN);
    expect(proxy(req('/%74rigger')).status).toBe(404);
    expect(proxy(req('/%61pi/live-trigger', undefined, 'POST')).status).toBe(404);
    expect(proxy(req('/%E0%A4%A')).status).toBe(400);
  });

  it('(c) a secret shorter than 32 chars never opens the gate', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TRIGGER_SECRET', 'short-secret');
    expect(checkTriggerAccess(req('/trigger', 'Bearer short-secret'))).toBe('denied');
  });

  it('(c) lets the admin token through in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TRIGGER_SECRET', ADMIN);
    expect(proxy(req('/trigger', `Bearer ${ADMIN}`)).status).toBe(200);
    const res = await liveTrigger(req('/api/live-trigger', `Bearer ${ADMIN}`, 'POST'));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
  });

  it('stays open outside production', () => {
    vi.stubEnv('NODE_ENV', 'test');
    expect(checkTriggerAccess(req('/trigger'))).toBe('open');
    expect(proxy(req('/trigger')).status).toBe(200);
  });
});

describe('audit ledger verifier', () => {
  function chain(n: number, merchantId: string | null = 'm1'): AuditChainFields[] {
    let prev = AUDIT_GENESIS_HASH;
    return Array.from({ length: n }, (_, i) => {
      const e = { actorType: 'SYSTEM', action: 'INGEST', entityId: `e${i}`, payloadHash: crypto.createHash('sha256').update(`p${i}`).digest('hex') };
      const rec = { id: `a${i}`, merchantId, ...e, previousHash: prev, currentHash: computeAuditEventHash(prev, e), createdAt: new Date(1_700_000_000_000 + i) };
      prev = rec.currentHash;
      return rec;
    });
  }

  it('passes an intact chain, including one written by MemoryDatabase', async () => {
    expect(verifyAuditChain(chain(5))).toMatchObject({ valid: true, checked: 5 });
    const mem = new (await import('../../packages/core/src/data/MemoryDatabase')).MemoryDatabase();
    for (let i = 0; i < 3; i++) {
      await mem.appendAuditEvent({ merchantId: 'm2', actorType: 'SYSTEM', action: 'X', entityType: 'T', entityId: `e${i}`, payloadHash: `h${i}` });
    }
    const rows = await mem.listAuditEvents({ merchantId: 'm2', order: 'asc' });
    expect(verifyAuditChain(rows as AuditChainFields[]).valid).toBe(true);
  });

  it('detects an edited payload hash', () => {
    const rows = chain(4);
    rows[2] = { ...rows[2], payloadHash: 'f'.repeat(64) };
    const report = verifyAuditChain(rows);
    expect(report.valid).toBe(false);
    expect(report.breaks[0]).toMatchObject({ id: 'a2', reason: 'HASH_MISMATCH' });
  });

  it('detects a deleted row as a broken link', () => {
    const rows = chain(4);
    rows.splice(1, 1);
    expect(verifyAuditChain(rows).breaks[0]).toMatchObject({ id: 'a2', reason: 'BROKEN_LINK' });
  });

  it('keeps separate merchant chains apart', () => {
    const a = chain(3, 'mA');
    const b = chain(3, 'mB').map((r) => ({ ...r, id: `b${r.id}` }));
    expect(verifyAuditChain([...a, ...b]).valid).toBe(true);
  });
});
