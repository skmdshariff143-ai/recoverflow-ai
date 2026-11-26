import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db } from '../../packages/core/src/db';
import { hashPassword } from '../../packages/core/src/password';
import { limitLogin, recordLoginFailure } from '../../apps/web/src/lib/server/login-limit';
import { POST as login } from '../../apps/web/src/app/api/auth/session/route';

const status = async (p: Promise<unknown>) => p.then(() => 200, (e: { status?: number }) => e.status ?? 500);

describe('round 7: login throttle counts failures only and skips the shared unknown-IP bucket', () => {
  beforeEach(() => vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST'));
  afterEach(() => vi.unstubAllEnvs());

  it('successful attempts never consume the failure budget', async () => {
    for (let i = 0; i < 100; i++) expect(await status(limitLogin('ok-user@example.com', '10.7.0.1'))).toBe(200);
  });

  it('locks the email+IP after 10 recorded failures', async () => {
    for (let i = 0; i < 10; i++) { await limitLogin('fail-user@example.com', '10.7.0.2'); await recordLoginFailure('fail-user@example.com', '10.7.0.2'); }
    expect(await status(limitLogin('fail-user@example.com', '10.7.0.2'))).toBe(429);
    expect(await status(limitLogin('fail-user@example.com', '10.7.0.3'))).toBe(200);
  });

  it('keeps a high attempt-rate ceiling per IP even without failures', async () => {
    for (let i = 0; i < 300; i++) await limitLogin(`a${i}@example.com`, '10.7.0.4');
    expect(await status(limitLogin('z@example.com', '10.7.0.4'))).toBe(429);
  });

  it('unknown IP has no per-IP bucket, only the per-email ceiling', async () => {
    for (let i = 0; i < 40; i++) { await limitLogin(`junk${i}@example.com`, 'unknown'); await recordLoginFailure(`junk${i}@example.com`, 'unknown'); }
    expect(await status(limitLogin('real@example.com', 'unknown'))).toBe(200);
    for (let i = 0; i < 50; i++) { await limitLogin('victim@example.com', 'unknown'); await recordLoginFailure('victim@example.com', 'unknown'); }
    expect(await status(limitLogin('victim@example.com', 'unknown'))).toBe(429);
  });
});

describe('round 7: sign-in route records only failed password checks', () => {
  const request = (email: string, password: string) => new NextRequest('http://localhost:3000/api/auth/session', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.7' },
    body: JSON.stringify({ method: 'password', email, password, organization: 'r7-workspace' }),
  });
  beforeEach(async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('TRUSTED_PROXY', 'true');
    vi.stubEnv('AUTH_SECRET', 'unit-test-only-secret-with-at-least-thirty-two-characters');
    vi.stubEnv('APP_URL', 'http://localhost:3000');
    db.clear?.(); db.seedDefaults?.();
    const user = await db.createUser({ email: 'r7@example.test', passwordHash: await hashPassword('r7-correct-password') });
    const org = await db.createOrganization({ name: 'R7', slug: 'r7-workspace' });
    await db.createMembership({ userId: user.id, organizationId: org.id, role: 'OWNER' });
    const merchant = await db.getMerchant('merchant_default_01');
    await db.upsertMerchant({ ...merchant!, organizationId: org.id });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('12 successful sign-ins are not throttled', async () => {
    for (let i = 0; i < 12; i++) expect((await login(request('r7@example.test', 'r7-correct-password'))).status).toBe(200);
  });

  it('the 11th wrong password from one IP is throttled', async () => {
    for (let i = 0; i < 10; i++) expect((await login(request('r7@example.test', 'wrong'))).status).toBe(401);
    expect((await login(request('r7@example.test', 'wrong'))).status).toBe(429);
  });
});
