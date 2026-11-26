import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { db, globalIdempotency, type CartEvent } from '@recoverflow/core';

const send = vi.hoisted(() => vi.fn());
const concierge = vi.hoisted(() => vi.fn());

vi.mock('@recoverflow/jobs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@recoverflow/jobs')>()),
  sendWhatsAppMessage: send,
}));
vi.mock('@recoverflow/agents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@recoverflow/agents')>()),
  runConciergeAgent: concierge,
}));

import { POST } from '../../apps/web/src/app/api/webhooks/whatsapp/route';

const SECRET = 'wa_test_secret_1234';
const MERCHANT = 'merchant_default_01';
const PHONE = '14155550123';
const CART_ID = 'cart_wa_correctness_01';

function post(text: string, id: string) {
  const raw = JSON.stringify({
    entry: [{ changes: [{ value: { messages: [{ id, from: PHONE, text: { body: text } }] } }] }],
  });
  const sig = `sha256=${crypto.createHmac('sha256', SECRET).update(raw).digest('hex')}`;
  return POST(
    new NextRequest('http://localhost:3000/api/webhooks/whatsapp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
      body: raw,
    })
  );
}

async function outboundLogs() {
  return (await db.listMessageLogs(MERCHANT)).filter((l) => l.cartEventId === CART_ID && l.direction === 'OUTBOUND');
}

beforeEach(async () => {
  vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
  vi.stubEnv('WHATSAPP_APP_SECRET', SECRET);
  send.mockReset();
  concierge.mockReset();
  concierge.mockResolvedValue({ reply: 'hello back', escalateToAdmin: false });
  send.mockResolvedValue({ success: true, simulated: true });
  await db.upsertCartEvent({
    id: CART_ID,
    cartToken: 'tok_wa_correctness_01',
    merchantId: MERCHANT,
    customerPhone: `+${PHONE}`,
    status: 'ABANDONED',
    checkoutUrl: 'https://example.com/c/1',
    items: [],
    totalPrice: 10,
    currency: 'USD',
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as CartEvent);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('C2: delivery status reflects the send result', () => {
  const cases: Array<[string, { success: boolean; simulated?: boolean; error?: string }, string]> = [
    ['simulated (DEMO/TEST)', { success: true, simulated: true }, 'DELIVERED'],
    ['real success', { success: true, simulated: false }, 'SENT'],
    ['CREDENTIALS_UNCONFIGURED in LIVE', { success: false, error: 'CREDENTIALS_UNCONFIGURED: missing' }, 'FAILED'],
    ['PROVIDER_TIMEOUT', { success: false, error: 'PROVIDER_TIMEOUT' }, 'FAILED'],
  ];
  it.each(cases)('%s maps to the right status', async (_name, result, expected) => {
    send.mockResolvedValue(result);
    const res = await post('hi there', `wamid.map.${expected}.${crypto.randomUUID()}`);
    expect(res.status).toBe(200);
    const logs = await outboundLogs();
    expect(logs.at(-1)?.deliveryStatus).toBe(expected);
  });
});

describe('C3: webhook idempotency and ids', () => {
  it('a replayed message id does not send a second reply', async () => {
    const id = `wamid.replay.${crypto.randomUUID()}`;
    const first = await post('hello', id);
    expect((await first.json()).status).toBe('success');
    const second = await post('hello', id);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ status: 'duplicate' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(concierge).toHaveBeenCalledTimes(1);
  });

  it('releases the key when processing fails so the retry is processed', async () => {
    const id = `wamid.fail.${crypto.randomUUID()}`;
    concierge.mockRejectedValueOnce(new Error('boom'));
    const failed = await post('hello', id);
    expect(failed.status).toBeGreaterThanOrEqual(500);
    const retry = await post('hello', id);
    expect((await retry.json()).status).toBe('success');
  });

  it('keeps the key held after a delivered reply when the outbound log throws', async () => {
    const id = `wamid.postsend.${crypto.randomUUID()}`;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = db.logMessage.bind(db);
    const logSpy = vi.spyOn(db, 'logMessage').mockImplementation(async (entry) => {
      if (entry.direction === 'OUTBOUND') throw new Error('db down');
      return original(entry);
    });
    try {
      const first = await post('hello', id);
      expect(first.status).toBe(200);
      expect(errSpy).toHaveBeenCalled();
      const second = await post('hello', id);
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual({ status: 'duplicate' });
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      logSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it('keys are tenant-prefixed', async () => {
    const id = `wamid.tenant.${crypto.randomUUID()}`;
    await post('hello', id);
    expect(await globalIdempotency.acquire(`whatsapp:msg:${MERCHANT}:${id}`, 10)).toBe(false);
  });

  it('message log ids are unique for distinct messages', async () => {
    await post('one', `wamid.u1.${crypto.randomUUID()}`);
    await post('two', `wamid.u2.${crypto.randomUUID()}`);
    const logs = (await db.listMessageLogs(MERCHANT)).filter((l) => l.cartEventId === CART_ID);
    expect(new Set(logs.map((l) => l.id)).size).toBe(logs.length);
    expect(logs.every((l) => !/^msg_(in|out)_\d+$/.test(l.id))).toBe(true);
  });
});
