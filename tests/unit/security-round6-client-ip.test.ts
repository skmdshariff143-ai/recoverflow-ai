import { describe, it, expect, afterEach, vi } from 'vitest';
import { getClientIp } from '../../apps/web/src/lib/http';

const req = (headers: Record<string, string>) => new Request('http://localhost/x', { headers });
const spoof = { 'x-vercel-forwarded-for': '1.1.1.1', 'x-real-ip': '2.2.2.2', 'x-forwarded-for': '3.3.3.3, 4.4.4.4' };

describe('M3: getClientIp trusts forwarding headers only behind a trusted proxy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('ignores spoofable headers off-proxy and uses a constant bucket', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', '');
    expect(getClientIp(req(spoof))).toBe('unknown');
    expect(getClientIp(req({ 'x-forwarded-for': '9.9.9.9' }))).toBe('unknown');
  });

  it('honours the headers on Vercel', () => {
    vi.stubEnv('VERCEL', '1');
    expect(getClientIp(req(spoof))).toBe('1.1.1.1');
    expect(getClientIp(req({ 'x-forwarded-for': '3.3.3.3, 4.4.4.4' }))).toBe('4.4.4.4');
  });

  it('honours the headers when TRUSTED_PROXY=true', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', 'true');
    expect(getClientIp(req({ 'x-real-ip': '2.2.2.2' }))).toBe('2.2.2.2');
  });
});
