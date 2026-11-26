import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { limitLogin, recordLoginFailure } from '../../apps/web/src/lib/server/login-limit';

async function attempt(email: string, ip: string): Promise<number> {
  try {
    await limitLogin(email, ip);
    await recordLoginFailure(email, ip);
    return 200;
  } catch (e) {
    return (e as { status?: number }).status ?? 500;
  }
}

describe('M4: login throttle is keyed on IP and email+IP', () => {
  beforeEach(() => vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST'));
  afterEach(() => vi.unstubAllEnvs());

  it('locks an attacker IP out of an email without locking a victim on another IP', async () => {
    const email = 'victim-a@example.com';
    for (let i = 0; i < 10; i++) expect(await attempt(email, '10.0.0.1')).toBe(200);
    expect(await attempt(email, '10.0.0.1')).toBe(429);
    expect(await attempt(email, '10.0.0.2')).toBe(200);
  });

  it('caps total attempts per IP across different emails', async () => {
    for (let i = 0; i < 30; i++) expect(await attempt(`user${i}@example.com`, '10.0.1.1')).toBe(200);
    expect(await attempt('another@example.com', '10.0.1.1')).toBe(429);
  });

  it('applies a global per-email ceiling across IPs', async () => {
    const email = 'victim-b@example.com';
    for (let i = 0; i < 50; i++) expect(await attempt(email, `10.1.${Math.floor(i / 5)}.${i % 5}`)).toBe(200);
    expect(await attempt(email, '10.9.9.9')).toBe(429);
  });
});
