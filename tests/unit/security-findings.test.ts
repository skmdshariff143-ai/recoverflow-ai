import { describe, it, expect, afterEach, vi } from 'vitest';
import { encryptCredential, decryptCredential, liveWebhookStore, PrismaDatabase, type Merchant } from '@recoverflow/core';
import { isTestBypassAllowed, requireServiceToken } from '@/lib/apiGuards';
import { GET as razorpayGet, DELETE as razorpayDelete } from '@/app/api/webhooks/razorpay/route';

const KEY_32 = 'k'.repeat(32);

afterEach(() => {
  vi.unstubAllEnvs();
});

function stubMode(mode: string, extra: Record<string, string> = {}) {
  vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
  vi.stubEnv('ENCRYPTION_KEY', '');
  for (const [k, v] of Object.entries(extra)) vi.stubEnv(k, v);
}

describe('H1: credential encryption key', () => {
  it('LIVE without a key throws', () => {
    stubMode('LIVE', { NEXTAUTH_SECRET: KEY_32 });
    expect(() => encryptCredential('secret')).toThrow(/ENCRYPTION_KEY/);
  });

  it('SANDBOX without a key throws', () => {
    stubMode('SANDBOX');
    expect(() => encryptCredential('secret')).toThrow(/ENCRYPTION_KEY/);
  });

  it('LIVE with a short key throws', () => {
    stubMode('LIVE', { ENCRYPTION_KEY: 'short' });
    expect(() => encryptCredential('secret')).toThrow(/ENCRYPTION_KEY/);
  });

  it('LIVE with a 32+ char key round-trips', () => {
    stubMode('LIVE', { ENCRYPTION_KEY: KEY_32 });
    expect(decryptCredential(encryptCredential('secret'))).toBe('secret');
  });

  it('DEMO still works without a key', () => {
    stubMode('DEMO');
    expect(decryptCredential(encryptCredential('secret'))).toBe('secret');
  });
});

describe('H2: live webhook store endpoints', () => {
  const req = () => new Request('http://localhost/api/webhooks/razorpay') as never;

  it.each(['LIVE', 'SANDBOX'])('GET and DELETE are refused in %s', async (mode) => {
    stubMode(mode);
    const get = await razorpayGet(req());
    const del = await razorpayDelete(req());
    expect(get.status).toBe(404);
    expect(del.status).toBe(404);
    expect(JSON.stringify(await get.json())).not.toContain('payments');
  });

  it('GET still works in DEMO', async () => {
    stubMode('DEMO', { RECOVERFLOW_ALLOW_ANON_DEMO: 'true' });
    liveWebhookStore.clear();
    const get = await razorpayGet(req());
    expect(get.status).toBe(200);
  });
});

describe('M1: test-bypass headers', () => {
  const withHeader = (name: string) => new Request('http://localhost/x', { headers: { [name]: 'true' } });

  it.each(['LIVE', 'SANDBOX'])('rejects bypass in %s even with NODE_ENV=development', (mode) => {
    stubMode(mode, { NODE_ENV: 'development' });
    expect(isTestBypassAllowed(withHeader('x-test-bypass'), 'x-test-bypass')).toBe(false);
  });

  it.each(['DEMO', 'TEST'])('allows bypass in %s with NODE_ENV=development', (mode) => {
    stubMode(mode, { NODE_ENV: 'development' });
    expect(isTestBypassAllowed(withHeader('x-test-bypass'), 'x-test-bypass')).toBe(true);
  });

  it('rejects bypass in production and when header is absent', () => {
    stubMode('DEMO', { NODE_ENV: 'production' });
    expect(isTestBypassAllowed(withHeader('x-test-bypass'), 'x-test-bypass')).toBe(false);
    stubMode('DEMO', { NODE_ENV: 'development' });
    expect(isTestBypassAllowed(new Request('http://localhost/x'), 'x-test-bypass')).toBe(false);
  });
});

describe('M2: demo admin token', () => {
  const withToken = () => new Request('http://localhost/x', { headers: { 'x-admin-token': 'demo-admin-token' } });

  it('is rejected in LIVE/SANDBOX when ADMIN_API_TOKEN is unset', () => {
    for (const mode of ['LIVE', 'SANDBOX']) {
      stubMode(mode, { NODE_ENV: 'development', ADMIN_API_TOKEN: '' });
      expect(requireServiceToken(withToken())?.status).toBeGreaterThanOrEqual(401);
    }
  });

  it('is accepted in DEMO when ADMIN_API_TOKEN is unset', () => {
    stubMode('DEMO', { NODE_ENV: 'development', ADMIN_API_TOKEN: '' });
    expect(requireServiceToken(withToken())).toBeNull();
  });
});

describe('M7: merchant webhook secret default', () => {
  it('upsertMerchant without a secret creates a distinct random 64-char hex secret each call', async () => {
    const upsert = vi.fn(async (args: { create: { webhookSecret: string } }) => args.create);
    const prisma = { merchant: { upsert } } as unknown as ConstructorParameters<typeof PrismaDatabase>[0];
    const database = new PrismaDatabase(prisma);
    const base = { id: 'm1', storeName: 'S', shopDomain: 'a.myshopify.com' } as Merchant;
    await database.upsertMerchant(base);
    await database.upsertMerchant({ ...base, id: 'm2' });
    const [first, second] = upsert.mock.calls.map(([args]) => args.create.webhookSecret);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });
});
