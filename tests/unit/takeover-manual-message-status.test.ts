import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { db, type CartEvent } from '@recoverflow/core';

const send = vi.hoisted(() => vi.fn());

vi.mock('@recoverflow/jobs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@recoverflow/jobs')>()),
  sendWhatsAppMessage: send,
}));

import { POST } from '@/app/api/chat/takeover/route';

const MERCHANT = 'merchant_default_01';

async function makeCart(over: Partial<CartEvent> = {}): Promise<string> {
  const id = `cart_takeover_status_${crypto.randomUUID()}`;
  await db.upsertCartEvent({
    id,
    cartToken: `tok_${id}`,
    merchantId: MERCHANT,
    customerPhone: '+15550002222',
    status: 'ABANDONED',
    checkoutUrl: 'https://example.com/c/1',
    items: [],
    totalPrice: 10,
    currency: 'USD',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  } as unknown as CartEvent);
  return id;
}

function call(cartId: string) {
  return POST(
    new NextRequest('http://localhost:3000/api/chat/takeover', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'secure-admin-service-token-12345' },
      body: JSON.stringify({ cartId, isTakenOver: true, manualMessage: 'hi from agent' }),
    })
  );
}

async function lastLog(cartId: string) {
  return (await db.listMessageLogs(MERCHANT)).filter((l) => l.cartEventId === cartId && l.direction === 'OUTBOUND').at(-1);
}

beforeEach(() => {
  vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
  vi.stubEnv('ADMIN_API_TOKEN', 'secure-admin-service-token-12345');
  send.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('takeover manual message reflects the send result', () => {
  it('failed send logs FAILED and reports messageSent false with the error', async () => {
    send.mockResolvedValue({ success: false, error: 'PROVIDER_TIMEOUT' });
    const cartId = await makeCart();
    const body = await (await call(cartId)).json();
    expect(body.messageSent).toBe(false);
    expect(body.error).toBe('PROVIDER_TIMEOUT');
    expect((await lastLog(cartId))?.deliveryStatus).toBe('FAILED');
    expect(await db.isAdminTakenOver(cartId)).toBe(true);
  });

  it('real success logs SENT', async () => {
    send.mockResolvedValue({ success: true, simulated: false });
    const cartId = await makeCart();
    const body = await (await call(cartId)).json();
    expect(body.messageSent).toBe(true);
    const log = await lastLog(cartId);
    expect(log?.deliveryStatus).toBe('SENT');
    expect(log?.id).toMatch(/^msg_admin_[0-9a-f-]{36}$/);
  });

  it('simulated success logs DELIVERED', async () => {
    send.mockResolvedValue({ success: true, simulated: true });
    const cartId = await makeCart();
    expect((await (await call(cartId)).json()).messageSent).toBe(true);
    expect((await lastLog(cartId))?.deliveryStatus).toBe('DELIVERED');
  });

  it('no customer phone reports messageSent false with a reason and keeps the lock', async () => {
    const cartId = await makeCart({ customerPhone: undefined });
    const body = await (await call(cartId)).json();
    expect(body.messageSent).toBe(false);
    expect(body.error).toMatch(/phone/i);
    expect(send).not.toHaveBeenCalled();
    expect(await db.isAdminTakenOver(cartId)).toBe(true);
  });

  it('unknown merchant reports messageSent false and keeps the lock', async () => {
    const cartId = await makeCart({ merchantId: 'merchant_missing_xyz' });
    const body = await (await call(cartId)).json();
    expect(body.messageSent).toBe(false);
    expect(body.error).toMatch(/merchant/i);
    expect(send).not.toHaveBeenCalled();
  });
});
