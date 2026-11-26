import { describe, it, expect, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getClientIp } from '../../apps/web/src/lib/http';
import { enforceRateLimit } from '../../apps/web/src/lib/apiGuards';

const req = (headers: Record<string, string>) => new Request('http://localhost/x', { headers });

describe('round 7: TRUSTED_PROXY_HOPS selects the XFF entry hops-from-the-right', () => {
  afterEach(() => vi.unstubAllEnvs());
  const xff = { 'x-forwarded-for': '6.6.6.6, 7.7.7.7, 8.8.8.8' };

  it('defaults to 1 hop (rightmost)', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', 'true');
    expect(getClientIp(req(xff))).toBe('8.8.8.8');
  });

  it('takes the entry two from the right with TRUSTED_PROXY_HOPS=2', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', 'true');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(getClientIp(req(xff))).toBe('7.7.7.7');
  });

  it('answers unknown when the chain is shorter than the hop count or the value is invalid', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', 'true');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '5');
    expect(getClientIp(req(xff))).toBe('unknown');
    vi.stubEnv('TRUSTED_PROXY_HOPS', 'abc');
    expect(getClientIp(req(xff))).toBe('8.8.8.8');
  });

  it('answers unknown, not a shared loopback bucket, when a trusted proxy sends no header', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', 'true');
    expect(getClientIp(req({}))).toBe('unknown');
  });
});

describe('round 7: LIVE/SANDBOX fail loudly without a trusted proxy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['LIVE', 'SANDBOX'])('%s throws StartupConfigurationError', (mode) => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', '');
    expect(() => getClientIp(req({}))).toThrow(/TRUSTED_PROXY/);
  });

  it.each(['DEMO', 'TEST'])('%s keeps answering unknown', (mode) => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', '');
    expect(getClientIp(req({}))).toBe('unknown');
  });

  it('LIVE is fine on Vercel or with TRUSTED_PROXY=true', () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'LIVE');
    vi.stubEnv('VERCEL', '1');
    expect(getClientIp(req({ 'x-real-ip': '2.2.2.2' }))).toBe('2.2.2.2');
  });
});

describe('round 7: enforceRateLimit skips IP-keyed limiting for the unknown bucket', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('never 429s when no client IP can be determined', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', '');
    const mk = () => new NextRequest('http://localhost:3000/api/round7-unknown');
    for (let i = 0; i < 40; i++) expect(await enforceRateLimit(mk(), 5, 60000)).toBeNull();
  });

  it('still limits a known client IP', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('TRUSTED_PROXY', 'true');
    const mk = () => new NextRequest('http://localhost:3000/api/round7-known', { headers: { 'x-forwarded-for': '192.0.2.77' } });
    for (let i = 0; i < 5; i++) expect(await enforceRateLimit(mk(), 5, 60000)).toBeNull();
    expect((await enforceRateLimit(mk(), 5, 60000))?.status).toBe(429);
  });
});
