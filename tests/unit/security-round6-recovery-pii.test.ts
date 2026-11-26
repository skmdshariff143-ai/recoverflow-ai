import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db } from '../../packages/core/src/db';
import { POST as login } from '../../apps/web/src/app/api/auth/session/route';
import { GET as getEvents } from '../../apps/web/src/app/api/recovery/events/route';
import { GET as getStream } from '../../apps/web/src/app/api/recovery/stream/route';

async function tokenFor(role: string) {
  const res = await login(new NextRequest('http://localhost:3000/api/auth/session', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000' },
    body: JSON.stringify({ method: 'demo', role }),
  }));
  return res.headers.get('set-cookie')!.split(';')[0].replace('recoverflow_session=', '');
}

const authed = (url: string, token: string, signal?: AbortSignal) =>
  new NextRequest(url, { headers: { authorization: `Bearer ${token}`, host: 'localhost:3000' }, signal });

describe('M6: recovery events/stream mask PII without audit:export', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubEnv('RECOVERFLOW_ALLOW_ANON_DEMO', 'false');
    db.clear?.();
    db.seedDefaults?.();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function seededPii() {
    const carts = await db.listCartEvents('merchant_default_01');
    return carts.flatMap((c) => [c.customerEmail, c.customerPhone, c.customerName]).filter((v): v is string => Boolean(v));
  }

  it('VIEWER gets masked carts from /events', async () => {
    const pii = await seededPii();
    expect(pii.length).toBeGreaterThan(0);
    const res = await getEvents(authed('http://localhost:3000/api/recovery/events', await tokenFor('VIEWER')));
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    for (const value of pii) expect(text).not.toContain(value);
  });

  it('ADMIN (audit:export) still gets raw carts from /events', async () => {
    const pii = await seededPii();
    const res = await getEvents(authed('http://localhost:3000/api/recovery/events', await tokenFor('ADMIN')));
    const text = JSON.stringify(await res.json());
    expect(pii.some((value) => text.includes(value))).toBe(true);
  });

  it('VIEWER gets masked carts from /stream', async () => {
    const pii = await seededPii();
    const abort = new AbortController();
    const res = await getStream(authed('http://localhost:3000/api/recovery/stream', await tokenFor('VIEWER'), abort.signal));
    const { value } = await res.body!.getReader().read();
    abort.abort();
    const text = new TextDecoder().decode(value);
    expect(text).toContain('timestamp');
    for (const v of pii) expect(text).not.toContain(v);
  });
});
