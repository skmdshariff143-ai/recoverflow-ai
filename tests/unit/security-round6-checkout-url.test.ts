import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { db } from '@recoverflow/core';
import { isSafeCheckoutUrl, httpsUrlOrNull } from '../../apps/web/src/lib/checkout-url';
import { buildResponsiveCartEmailHtml } from '../../packages/jobs/src/channels/resend';
import * as Checkouts from '../../apps/web/src/app/api/webhooks/shopify/checkouts/route';

const SHOP = 'aurora.myshopify.com';

describe('M8: checkout URL validator', () => {
  it.each([
    'https://aurora.myshopify.com/checkouts/c/t/recover',
    'https://pay.brand.com/checkouts/1',
  ])('accepts %s', (url) => expect(isSafeCheckoutUrl(url, [SHOP, 'pay.brand.com'])).toBe(true));

  it.each([
    'https://attacker-store.myshopify.com/checkouts/1',
    'http://aurora.myshopify.com/x',
    'javascript:alert(1)',
    'https://evil.com/x',
    'https://aurora.myshopify.com.evil.com/x',
    'https://user@evil.com/x',
    'https://aurora.myshopify.com/x" onclick="x',
    'not a url',
    '',
  ])('rejects %s', (url) => expect(isSafeCheckoutUrl(url, [SHOP])).toBe(false));

  it('httpsUrlOrNull only returns https URLs', () => {
    expect(httpsUrlOrNull('https://a.com/x')).toBe('https://a.com/x');
    expect(httpsUrlOrNull('javascript:alert(1)')).toBeNull();
    expect(httpsUrlOrNull('http://a.com')).toBeNull();
    expect(httpsUrlOrNull(undefined)).toBeNull();
  });
});

describe('M8: email HTML escapes the checkout URL', () => {
  it('does not let a quote break out of the href', () => {
    const html = buildResponsiveCartEmailHtml({
      to: 'a@b.com', customerName: 'A', storeName: 'S', currency: 'USD', totalPrice: 1,
      items: [{ id: '1', title: 'T', price: 1, quantity: 1 }],
      checkoutUrl: 'https://aurora.myshopify.com/x"><script>alert(1)</script>',
    } as never);
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
  });
});

describe('M8: checkouts webhook ignores invalid checkout URLs at ingest', () => {
  const SECRET = 'whsec_round6_checkout_secret';
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'LIVE');
    vi.stubEnv('ENCRYPTION_KEY', 'test_encryption_key_min_32_chars_long!');
    db.clear?.();
    db.seedDefaults?.();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function post(token: string, url: string) {
    const a = (await db.getMerchant('merchant_default_01'))!;
    await db.upsertMerchant({ ...a, id: 'merchant_r6', storeUrl: `https://${SHOP}`, shopDomain: SHOP, webhookSecret: SECRET });
    const body = JSON.stringify({ token, abandoned_checkout_url: url, total_price: '10', line_items: [] });
    await Checkouts.POST(new NextRequest('http://localhost:3000/api/webhooks/shopify/checkouts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-shopify-shop-domain': SHOP,
        'x-shopify-hmac-sha256': crypto.createHmac('sha256', SECRET).update(body).digest('base64'),
      },
      body,
    }));
    return (await db.getCartByToken(token))!;
  }

  it('replaces an off-host URL with the merchant default', async () => {
    const cart = await post('tok_evil', 'https://evil.com/steal');
    expect(cart.checkoutUrl).toBe(`https://${SHOP}/checkouts/c/tok_evil/recover`);
  });

  it('replaces another myshopify.com store URL with the merchant default', async () => {
    const cart = await post('tok_other', 'https://attacker-store.myshopify.com/checkouts/abc');
    expect(cart.checkoutUrl).toBe(`https://${SHOP}/checkouts/c/tok_other/recover`);
  });

  it('keeps a valid shop URL', async () => {
    const url = `https://${SHOP}/checkouts/abc`;
    const cart = await post('tok_ok', url);
    expect(cart.checkoutUrl).toBe(url);
  });
});
