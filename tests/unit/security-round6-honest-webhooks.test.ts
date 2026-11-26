import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { db } from '../../packages/core/src/db';
import { POST as whatsapp } from '../../apps/web/src/app/api/webhooks/whatsapp/route';
import { POST as gdpr } from '../../apps/web/src/app/api/webhooks/shopify/gdpr/route';

describe('M1: WhatsApp flow reply cannot mark a cart RECOVERED', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('WHATSAPP_APP_SECRET', 'round6_whatsapp_app_secret_value');
    db.clear?.();
    db.seedDefaults?.();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('keeps the cart status and sends a neutral acknowledgement', async () => {
    const cart = (await db.listCartEvents('merchant_default_01')).find((c) => c.status !== 'RECOVERED' && c.customerPhone)!;
    expect(cart).toBeDefined();
    const before = cart.status;
    const body = JSON.stringify({
      entry: [{ changes: [{ value: {
        metadata: { phone_number_id: 'x', display_phone_number: '1' },
        messages: [{ from: cart.customerPhone!.replace('+', ''), id: 'wamid.1', type: 'interactive',
          interactive: { type: 'nfm_reply', nfm_reply: { response_json: JSON.stringify({ cart_token: cart.cartToken, paid: true }) } } }],
      } }] }],
    });
    const res = await whatsapp(new NextRequest('http://localhost:3000/api/webhooks/whatsapp', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-bypass': 'true' }, body,
    }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.recovered).not.toBe(true);
    expect((await db.getCartById(cart.id))!.status).toBe(before);
    const logged = (await db.listMessageLogs('merchant_default_01')).filter((m) => m.cartEventId === cart.id && m.direction === 'OUTBOUND');
    const text = logged.map((m) => m.content).join('\n');
    expect(text).not.toMatch(/Order Confirmed|processed successfully/i);
  });
});

describe('M11: Shopify GDPR responses do not claim completed work', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    db.clear?.();
    db.seedDefaults?.();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function call(topic: string) {
    const merchant = (await db.getMerchant('merchant_default_01'))!;
    const body = JSON.stringify({ customer: { phone: '+15550001111' } });
    const res = await gdpr(new NextRequest('http://localhost:3000/api/webhooks/shopify/gdpr', {
      method: 'POST',
      headers: {
        'x-shopify-topic': topic,
        'x-shopify-shop-domain': merchant.shopDomain || new URL(merchant.storeUrl).hostname,
        'x-shopify-hmac-sha256': crypto.createHmac('sha256', merchant.webhookSecret).update(body).digest('base64'),
      },
      body,
    }));
    return { res, json: await res.json(), merchant };
  }

  it.each(['customers/data_request', 'shop/redact'])('%s returns queued_manual_review and writes an audit event', async (topic) => {
    const { res, json, merchant } = await call(topic);
    expect(res.status).toBe(200);
    expect(json).toEqual({ received: true, status: 'queued_manual_review' });
    const audit = await db.listAuditEvents({ merchantId: merchant.id, limit: 50 });
    expect(audit.some((e) => e.action === `GDPR_${topic.replace('/', '_').toUpperCase()}_PENDING`)).toBe(true);
  });

  it('customers/redact still suppresses the customer', async () => {
    const { res, json } = await call('customers/redact');
    expect(res.status).toBe(200);
    expect(json.action).toBe('customer_redacted');
  });
});
