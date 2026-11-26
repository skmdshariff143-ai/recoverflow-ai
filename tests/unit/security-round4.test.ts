import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { db } from '@recoverflow/core';
import { linksStayOnCheckoutHost } from '../../packages/agents/src/security/link-guard';
import { sendWhatsAppCatalogCheckout } from '../../packages/jobs/src/channels/whatsapp';
import { dispatchVipVoiceRescue } from '../../packages/agents/src/voice-agent';
import * as ShopifyFulfillments from '../../apps/web/src/app/api/webhooks/shopify/fulfillments/route';

const CHECKOUT = 'https://aurora.myshopify.com/checkouts/c/tok_1/recover';

describe('link guard: off-host link detection', () => {
  it.each([
    'Pay at evil.com/pay now',
    'Grab it via bit.ly/x today',
    'Visit www.evil.com',
    'Pay at https://evil.example/pay',
    'See https://aurora.myshopify.com.evil.com/x',
  ])('rejects: %s', (text) => {
    expect(linksStayOnCheckoutHost(text, CHECKOUT)).toBe(false);
  });

  it.each([
    `Finish here: ${CHECKOUT}`,
    'Finish at aurora.myshopify.com/checkouts/c/tok_1/recover',
    'Rated 4.5 stars, only Rs. 499 or Rs.499, v2.0 fabric',
    'Made of 100% cotton. Ships in 2.5 days.',
  ])('allows: %s', (text) => {
    expect(linksStayOnCheckoutHost(text, CHECKOUT)).toBe(true);
  });

  it('fails closed when the checkout URL is invalid', () => {
    expect(linksStayOnCheckoutHost('hello', 'not a url')).toBe(false);
  });
});

describe('channels fail closed without credentials in LIVE/SANDBOX', () => {
  afterEach(() => vi.unstubAllEnvs());

  const catalogPayload = {
    to: '+15551230000',
    bodyText: 'hi',
    items: [{ retailerId: 'r1', title: 'T', price: 1, currency: 'USD' }],
    fallbackCtaUrl: CHECKOUT,
  };
  const voiceParams = {
    context: {
      cartId: 'c1',
      cartToken: 't1',
      customerPhone: '+15552345678',
      totalPrice: 1500,
      currency: 'USD',
      items: [{ title: 'Pen', price: 1500, quantity: 1 }],
      storeName: 'Archive',
      checkoutUrl: CHECKOUT,
    },
  };

  beforeEach(() => {
    vi.stubEnv('WHATSAPP_API_TOKEN', '');
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '');
    vi.stubEnv('TWILIO_ACCOUNT_SID', '');
    vi.stubEnv('TWILIO_AUTH_TOKEN', '');
  });

  it.each(['LIVE', 'SANDBOX'])('catalog checkout in %s without credentials fails', async (mode) => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
    const res = await sendWhatsAppCatalogCheckout(catalogPayload as never);
    expect(res.success).toBe(false);
    expect(res.simulated).toBeFalsy();
    expect(res.error).toContain('CREDENTIALS_UNCONFIGURED');
  });

  it('catalog checkout in DEMO still simulates success', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'DEMO');
    const res = await sendWhatsAppCatalogCheckout(catalogPayload as never);
    expect(res.success).toBe(true);
    expect(res.simulated).toBe(true);
  });

  it.each(['LIVE', 'SANDBOX'])('VIP voice rescue in %s without credentials fails', async (mode) => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
    const res = await dispatchVipVoiceRescue(voiceParams);
    expect(res.success).toBe(false);
    expect(res.simulated).toBe(false);
    expect(res.error).toContain('CREDENTIALS_UNCONFIGURED');
  });

  it('VIP voice rescue in DEMO still simulates success', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'DEMO');
    const res = await dispatchVipVoiceRescue(voiceParams);
    expect(res.success).toBe(true);
    expect(res.simulated).toBe(true);
  });
});

describe('tenant scoping gaps', () => {
  const DOMAIN_B = 'merchant-b.myshopify.com';
  const SECRET_B = 'merchant_b_webhook_secret';

  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'LIVE');
    vi.stubEnv('ENCRYPTION_KEY', 'test_encryption_key_min_32_chars_long!');
    db.clear?.();
    db.seedDefaults?.();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function seedMerchants() {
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

  const order = (merchantId: string, id: string, extra: Record<string, unknown>) =>
    ({
      id,
      merchantId,
      shopifyOrderId: `s_${id}`,
      orderNumber: `#${id}`,
      currency: 'USD',
      totalPrice: 10,
      financialStatus: 'PAID',
      fulfillmentStatus: 'UNFULFILLED',
      items: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      ...extra,
    }) as never;

  it('a fulfillment already owned by another merchant is ignored and left untouched', async () => {
    const { a } = await seedMerchants();
    await db.createOrUpdateFulfillment({
      id: 'ful_rec_a',
      orderId: 'order_x',
      merchantId: a.id,
      shopifyFulfillmentId: 'ful_shared',
      trackingCompany: 'DHL',
      trackingNumber: 'TRK_A',
      trackingUrl: 'https://t/a',
      status: 'IN_TRANSIT',
      estimatedDeliveryAt: new Date(),
      shippedAt: new Date(),
      deliveredAt: null,
      latestLocation: 'Hub',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);

    const body = JSON.stringify({ id: 'ful_shared', order_id: 'order_b_new', status: 'delivered', tracking_number: 'TRK_EVIL' });
    const res = await ShopifyFulfillments.POST(
      new NextRequest('http://localhost:3000/api/webhooks/shopify/fulfillments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-shopify-shop-domain': DOMAIN_B,
          'x-shopify-hmac-sha256': crypto.createHmac('sha256', SECRET_B).update(body).digest('base64'),
        },
        body,
      })
    );

    expect(await res.json()).toEqual({ received: true, ignored: true });
    const kept = (await db.getFulfillmentByShopifyId('ful_shared'))!;
    expect(kept.merchantId).toBe(a.id);
    expect(kept.trackingNumber).toBe('TRK_A');
    expect(kept.status).toBe('IN_TRANSIT');
  });

  it('orders lookup by email alone is scoped to the merchant', async () => {
    const { a, b } = await seedMerchants();
    await db.createOrUpdateOrder(order(a.id, 'a1', { customerEmail: 'shared@example.com' }));
    await db.createOrUpdateOrder(order(b.id, 'b1', { customerEmail: 'shared@example.com' }));

    const found = await db.findOrdersByCustomer(a.id, 'shared@example.com');
    expect(found.map((o) => o.id)).toEqual(['a1']);
  });

  it('orders lookup by phone alone is scoped to the merchant', async () => {
    const { a, b } = await seedMerchants();
    await db.createOrUpdateOrder(order(a.id, 'a2', { customerPhone: '+919822222222' }));
    await db.createOrUpdateOrder(order(b.id, 'b2', { customerPhone: '+919822222222' }));

    const found = await db.findOrdersByCustomer(a.id, '+919822222222');
    expect(found.map((o) => o.id)).toEqual(['a2']);
  });
});
