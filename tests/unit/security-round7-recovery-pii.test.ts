import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db } from '../../packages/core/src/db';
import { globalSuppressionService } from '../../packages/core/src/suppression';
import { POST as login } from '../../apps/web/src/app/api/auth/session/route';
import { GET as getEvents } from '../../apps/web/src/app/api/recovery/events/route';

async function tokenFor(role: string) {
  const res = await login(new NextRequest('http://localhost:3000/api/auth/session', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000' },
    body: JSON.stringify({ method: 'demo', role }),
  }));
  return res.headers.get('set-cookie')!.split(';')[0].replace('recoverflow_session=', '');
}
const authed = (token: string) =>
  new NextRequest('http://localhost:3000/api/recovery/events', { headers: { authorization: `Bearer ${token}`, host: 'localhost:3000' } });

describe('round 7: recovery events mask suppressions and customer names in messages', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('RECOVERFLOW_ALLOW_ANON_DEMO', 'false');
    db.clear?.();
    db.seedDefaults?.();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function setup() {
    const cart = (await db.listCartEvents('merchant_default_01')).find((c) => c.customerName && c.customerName.length > 3)!;
    await db.logMessage({
      id: 'msg_r7', cartEventId: cart.id, merchantId: 'merchant_default_01', channel: 'WHATSAPP', direction: 'OUTBOUND',
      content: `Hi ${cart.customerName}, your cart is waiting`, deliveryStatus: 'SENT', createdAt: new Date().toISOString(),
    });
    await globalSuppressionService.suppress('merchant_default_01', 'shopper.r7@example.com', 'EMAIL');
    await globalSuppressionService.suppress('merchant_default_01', '+919812345678', 'PHONE');
    return cart;
  }

  it('VIEWER sees no raw suppression identifiers and no customer name in message text', async () => {
    const cart = await setup();
    const res = await getEvents(authed(await tokenFor('VIEWER')));
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain('shopper.r7@example.com');
    expect(text).not.toContain('919812345678');
    expect(text).not.toContain(cart.customerName!);
  });

  it('ADMIN still sees raw suppressions and message text', async () => {
    const cart = await setup();
    const res = await getEvents(authed(await tokenFor('ADMIN')));
    const text = JSON.stringify(await res.json());
    expect(text).toContain('shopper.r7@example.com');
    expect(text).toContain(`Hi ${cart.customerName}`);
  });
});
