import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db, encryptCredential, globalIdempotency } from '@recoverflow/core';
import { GET as shopifyCallback } from '@/app/api/auth/shopify/callback/route';
import { POST as ordersPost } from '@/app/api/webhooks/shopify/orders/route';
import { POST as whatsappPost } from '@/app/api/webhooks/whatsapp/route';

const MOCK_SECRETS = ['rf_shopify_secret_mock_88192', 'shpss_live_secret_key_99182'];
const API_SECRET = 'shopify_api_secret_for_tests_0123456789';
const KEY_32 = 'k'.repeat(32);
const SHOP = 'test-shop.myshopify.com';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function signedCallbackUrl(params: Record<string, string>, secret: string): string {
  const sp = new URLSearchParams(params);
  const message = [...sp.entries()].map(([k, v]) => `${k}=${v}`).sort().join('&');
  sp.set('hmac', crypto.createHmac('sha256', secret).update(message).digest('hex'));
  return `http://localhost:3000/api/auth/shopify/callback?${sp.toString()}`;
}

async function issueNonce(shop: string, nonce: string): Promise<void> {
  await globalIdempotency.acquire(`shopify:oauth:state:${shop}:${nonce}`, 600);
}

describe('crypto runtime-mode handling', () => {
  it('throws when mode is unset and NODE_ENV is production (round 6: fails closed on the mode itself)', () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', '');
    vi.stubEnv('RECOVERFLOW_ALLOW_ANON_DEMO', '');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ENCRYPTION_KEY', '');
    expect(() => encryptCredential('secret')).toThrow(/RECOVERFLOW_RUNTIME_MODE/);
  });

  it('throws on an invalid runtime mode value', () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'bogus');
    vi.stubEnv('ENCRYPTION_KEY', '');
    expect(() => encryptCredential('secret')).toThrow(/RECOVERFLOW_RUNTIME_MODE/);
  });

  it('treats a padded lowercase live mode as LIVE', () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', ' live ');
    vi.stubEnv('ENCRYPTION_KEY', '');
    expect(() => encryptCredential('secret')).toThrow(/ENCRYPTION_KEY/);
  });
});

describe('Shopify OAuth callback', () => {
  beforeEach(() => {
    vi.stubEnv('ENCRYPTION_KEY', KEY_32);
    db.clear?.();
    db.seedDefaults?.();
  });

  it('LIVE with SHOPIFY_API_SECRET unset returns 503', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'LIVE');
    vi.stubEnv('SHOPIFY_API_SECRET', '');
    const url = signedCallbackUrl({ shop: SHOP, code: 'c', state: 'n' }, MOCK_SECRETS[0]);
    const res = await shopifyCallback(new NextRequest(url));
    expect(res.status).toBe(503);
  });

  it.each(['evil.com', 'a.myshopify.com.evil.com', 'evil.com/x.myshopify.com'])(
    'rejects shop %s before any fetch',
    async (shop) => {
      vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
      vi.stubEnv('SHOPIFY_API_SECRET', API_SECRET);
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      const url = signedCallbackUrl({ shop, code: 'c', state: 'n' }, API_SECRET);
      const res = await shopifyCallback(new NextRequest(url));
      expect(res.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  );

  it('rejects a state nonce that was never issued', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('SHOPIFY_API_SECRET', API_SECRET);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const url = signedCallbackUrl({ shop: SHOP, code: 'c', state: 'forged' }, API_SECRET);
    const res = await shopifyCallback(new NextRequest(url));
    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('consumes the state nonce so it cannot be replayed', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('SHOPIFY_API_SECRET', API_SECRET);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ access_token: 'shpat_x', scope: 'read_orders' })));
    await issueNonce(SHOP, 'once');
    const url = signedCallbackUrl({ shop: SHOP, code: 'c', state: 'once' }, API_SECRET);
    expect((await shopifyCallback(new NextRequest(url))).status).toBe(302);
    expect((await shopifyCallback(new NextRequest(url))).status).toBe(400);
  });

  it('does not echo the token-exchange error body', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('SHOPIFY_API_SECRET', API_SECRET);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'UPSTREAM_SECRET_DETAIL' }, { status: 400 })));
    await issueNonce(SHOP, 'n2');
    const url = signedCallbackUrl({ shop: SHOP, code: 'c', state: 'n2' }, API_SECRET);
    const res = await shopifyCallback(new NextRequest(url));
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('UPSTREAM_SECRET_DETAIL');
  });

  it('an OAuth-created merchant never gets a literal mock secret', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('SHOPIFY_API_SECRET', API_SECRET);
    vi.stubEnv('SHOPIFY_WEBHOOK_SECRET', '');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ access_token: 'shpat_x', scope: 'read_orders' })));
    await issueNonce(SHOP, 'n3');
    const url = signedCallbackUrl({ shop: SHOP, code: 'c', state: 'n3' }, API_SECRET);
    expect((await shopifyCallback(new NextRequest(url))).status).toBe(302);
    const merchant = await db.getMerchantByShopDomain(SHOP);
    expect(merchant?.webhookSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(MOCK_SECRETS).not.toContain(merchant?.webhookSecret);
  });

  it('no webhook secret literal remains in the callback source', () => {
    const src = readFileSync(resolve(__dirname, '../../apps/web/src/app/api/auth/shopify/callback/route.ts'), 'utf8');
    expect(src.includes(MOCK_SECRETS[1])).toBe(false);
  });
});

describe('LIVE webhooks reject the test-bypass header', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'LIVE');
    vi.stubEnv('ENCRYPTION_KEY', KEY_32);
    vi.stubEnv('WHATSAPP_APP_SECRET', 'meta_test_secret_32_bytes_long_entropy');
    db.clear?.();
    db.seedDefaults?.();
  });

  it('shopify/orders returns 401 for a bad signature with x-test-bypass', async () => {
    const req = new NextRequest('http://localhost:3000/api/webhooks/shopify/orders', {
      method: 'POST',
      headers: {
        'x-shopify-shop-domain': 'aurora-apparel.myshopify.com',
        'x-shopify-hmac-sha256': 'bad',
        'x-test-bypass': 'true',
        'x-recoverflow-sim': 'true',
      },
      body: JSON.stringify({ id: 1 }),
    });
    expect((await ordersPost(req)).status).toBe(401);
  });

  it('whatsapp returns 401 for a bad signature with x-test-bypass', async () => {
    const req = new NextRequest('http://localhost:3000/api/webhooks/whatsapp', {
      method: 'POST',
      headers: { 'x-hub-signature-256': 'sha256=bad', 'x-test-bypass': 'true' },
      body: JSON.stringify({ entry: [] }),
    });
    expect((await whatsappPost(req)).status).toBe(401);
  });
});

describe('demo seed data under a production build', () => {
  it('seedDefaults works with NODE_ENV=production, DEMO mode and no ENCRYPTION_KEY', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'DEMO');
    vi.stubEnv('ENCRYPTION_KEY', '');
    expect(() => db.seedDefaults?.()).not.toThrow();
  });
});
