import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { db, globalIdempotency, type CartEvent, type Merchant } from '@recoverflow/core';
import { MemoryDatabase } from '../../packages/core/src/data/MemoryDatabase';
import { seedDemoDataset } from '../../packages/core/src/seed-data';
import { sendWhatsAppMessage } from '../../packages/jobs/src/channels/whatsapp';
import { sendCartRecoveryEmail } from '../../packages/jobs/src/channels/resend';
import * as ShopifyCheckouts from '../../apps/web/src/app/api/webhooks/shopify/checkouts/route';
import * as ShopifyFulfillments from '../../apps/web/src/app/api/webhooks/shopify/fulfillments/route';
import * as ShopifyOrders from '../../apps/web/src/app/api/webhooks/shopify/orders/route';

const DOMAIN_B = 'merchant-b.myshopify.com';
const SECRET_B = 'merchant_b_webhook_secret';

function signedRequest(route: string, domain: string, secret: string, payload: object): NextRequest {
  const body = JSON.stringify(payload);
  return new NextRequest(`http://localhost:3000/api/webhooks/shopify/${route}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-shopify-shop-domain': domain,
      'x-shopify-hmac-sha256': crypto.createHmac('sha256', secret).update(body).digest('base64'),
    },
    body,
  });
}

async function seedTwoMerchants(): Promise<{ a: Merchant; b: Merchant }> {
  const a = (await db.getMerchant('merchant_default_01'))!;
  const b = await db.upsertMerchant({
    ...a,
    id: 'merchant_b',
    storeUrl: `https://${DOMAIN_B}`,
    shopDomain: DOMAIN_B,
    webhookSecret: SECRET_B,
  });
  return { a, b };
}

function cartFor(merchantId: string, cartToken: string): CartEvent {
  return {
    id: `cart_${merchantId}_${cartToken}`,
    cartToken,
    merchantId,
    customerEmail: 'a-customer@example.com',
    customerPhone: '+919811111111',
    customerName: 'A Customer',
    currency: 'USD',
    totalPrice: 100,
    items: [{ id: 'i1', title: 'A item', price: 100, quantity: 1 }],
    status: 'ABANDONED',
    abandonmentType: 'CHECKOUT_STEP',
    recoveryStage: 'QUEUED',
    checkoutUrl: 'https://aurora-apparel.myshopify.com/checkouts/a',
    createdAt: new Date(),
    updatedAt: new Date(),
  } as CartEvent;
}

describe('Tenant isolation round 3', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'LIVE');
    vi.stubEnv('ENCRYPTION_KEY', 'test_encryption_key_min_32_chars_long!');
    db.clear?.();
    db.seedDefaults?.();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("merchant B's signed orders webhook cannot mark merchant A's cart RECOVERED", async () => {
    const { a } = await seedTwoMerchants();
    await db.upsertCartEvent(cartFor(a.id, 'tok_a_orders'));

    const res = await ShopifyOrders.POST(
      signedRequest('orders', DOMAIN_B, SECRET_B, { id: 7001, cart_token: 'tok_a_orders', email: 'a-customer@example.com', phone: '+919811111111' }),
    );

    expect(res.status).toBe(200);
    expect((await db.getCartByToken('tok_a_orders'))!.status).toBe('ABANDONED');
  });

  it("merchant B's checkout for A's cartToken does not overwrite A's contact data", async () => {
    const { a } = await seedTwoMerchants();
    await db.upsertCartEvent(cartFor(a.id, 'tok_a_checkout'));

    const res = await ShopifyCheckouts.POST(
      signedRequest('checkouts', DOMAIN_B, SECRET_B, { token: 'tok_a_checkout', email: 'attacker@example.com', phone: '+910000000000', line_items: [] }),
    );

    expect(await res.json()).toEqual({ received: true, ignored: true });
    const cart = (await db.getCartByToken('tok_a_checkout'))!;
    expect(cart.merchantId).toBe(a.id);
    expect(cart.customerEmail).toBe('a-customer@example.com');
    expect(cart.customerPhone).toBe('+919811111111');
  });

  it("fulfillments for A's order id from B are refused", async () => {
    const { a } = await seedTwoMerchants();
    await db.createOrUpdateOrder({
      id: 'ord_a_1', merchantId: a.id, shopifyOrderId: 'order_a_1', orderNumber: '#1001', currency: 'USD', totalPrice: 10,
      financialStatus: 'PAID', fulfillmentStatus: 'UNFULFILLED', items: [], createdAt: new Date(), updatedAt: new Date(),
    } as never);

    const res = await ShopifyFulfillments.POST(
      signedRequest('fulfillments', DOMAIN_B, SECRET_B, { id: 'ful_b_1', order_id: 'order_a_1', status: 'delivered' }),
    );

    expect(await res.json()).toEqual({ received: true, ignored: true });
    expect((await db.getOrderByShopifyId('order_a_1'))!.fulfillmentStatus).toBe('UNFULFILLED');
    expect(await db.getFulfillmentByShopifyId('ful_b_1')).toBeNull();
  });

  it('idempotency keys are prefixed with the merchant id', async () => {
    await seedTwoMerchants();
    const acquire = vi.spyOn(globalIdempotency, 'acquire');

    await ShopifyOrders.POST(signedRequest('orders', DOMAIN_B, SECRET_B, { id: 9001 }));
    await ShopifyCheckouts.POST(signedRequest('checkouts', DOMAIN_B, SECRET_B, { token: 'tok_idem', line_items: [] }));
    await ShopifyFulfillments.POST(signedRequest('fulfillments', DOMAIN_B, SECRET_B, { id: 'ful_idem', order_id: 'o_idem', updated_at: 'u' }));

    const keys = acquire.mock.calls.map((c) => String(c[0]));
    expect(keys).toHaveLength(3);
    for (const key of keys) expect(key).toContain('merchant_b');
  });
});

describe('Runtime mode normalization in channels', () => {
  afterEach(() => vi.unstubAllEnvs());

  it("treats ' live' as LIVE: WhatsApp without credentials does not simulate success", async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', ' live');
    vi.stubEnv('WHATSAPP_API_TOKEN', '');
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '');
    const result = await sendWhatsAppMessage({ to: '+919811111111', bodyText: 'hi' });
    expect(result.success).toBe(false);
  });

  it("treats ' live' as LIVE: email without credentials does not simulate success", async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', ' live');
    vi.stubEnv('RESEND_API_KEY', '');
    const result = await sendCartRecoveryEmail({
      to: 'a@example.com', customerName: 'A', items: [], totalPrice: 10, currency: 'USD', checkoutUrl: 'https://x.test', storeName: 'S',
    } as never);
    expect(result.success).toBe(false);
  });

  it('an invalid mode fails closed instead of simulating', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'prod');
    await expect(sendWhatsAppMessage({ to: '+919811111111', bodyText: 'hi' })).rejects.toThrow(/RECOVERFLOW_RUNTIME_MODE/);
  });
});

describe('Seed data encryption key', () => {
  afterEach(() => vi.unstubAllEnvs());

  it("seeds in NODE_ENV=production DEMO with ENCRYPTION_KEY='changeme'", () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'DEMO');
    vi.stubEnv('ENCRYPTION_KEY', 'changeme');
    expect(() => seedDemoDataset(new MemoryDatabase(), { clearExisting: true })).not.toThrow();
  });
});
