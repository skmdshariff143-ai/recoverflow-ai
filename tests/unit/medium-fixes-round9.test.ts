import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { globalIdempotency } from '@recoverflow/core';

const scheduleRecovery = vi.hoisted(() => vi.fn());
vi.mock('@recoverflow/jobs', async (orig) => {
  const actual = await orig<Record<string, unknown>>();
  return { ...actual, globalRecoveryQueue: { scheduleRecovery } };
});

import { POST } from '../../apps/web/src/app/api/webhooks/shopify/checkouts/route';

function checkoutReq(updatedAt: string) {
  return new NextRequest('http://localhost:3000/api/webhooks/shopify/checkouts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-recoverflow-sim': 'true' },
    body: JSON.stringify({ token: 'tok_release_test', updated_at: updatedAt, line_items: [] }),
  });
}

describe('M1: shopify checkout releases its idempotency key on failure', () => {
  beforeEach(() => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    scheduleRecovery.mockReset();
  });
  afterEach(() => {
    globalIdempotency.clear();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('processes a retry after a downstream failure instead of dropping it as a duplicate', async () => {
    const updatedAt = `2026-01-01T00:00:${Date.now() % 60}.${Date.now() % 1000}Z`;
    scheduleRecovery.mockRejectedValueOnce(new Error('queue down'));
    const first = await POST(checkoutReq(updatedAt));
    expect(first.status).toBe(500);

    scheduleRecovery.mockResolvedValueOnce({ delayMs: 1 });
    const retry = await POST(checkoutReq(updatedAt));
    expect(retry.status).toBe(200);
    expect((await retry.json()).status).toBe('queued');
  });

  it('schedules the job on the id the database returns, not a fresh one', async () => {
    const { db } = await import('@recoverflow/core');
    vi.spyOn(db, 'upsertCartEvent').mockImplementation(async (c) => ({ ...c, id: 'cart_evt_existing' }));
    scheduleRecovery.mockResolvedValueOnce({ delayMs: 1 });
    const res = await POST(checkoutReq(`2026-02-02T${Date.now()}`));
    expect((await res.json()).cartEventId).toBe('cart_evt_existing');
    expect(scheduleRecovery.mock.calls[0][0]).toBe('cart_evt_existing');
  });
});

describe('M4: one-time warning when rate limiting is off for an untrusted client IP', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'DEMO');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUSTED_PROXY', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('warns exactly once across many requests', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { enforceRateLimit } = await import('../../apps/web/src/lib/apiGuards');
    const req = new Request('http://localhost:3000/api/x');
    expect(await enforceRateLimit(req)).toBeNull();
    expect(await enforceRateLimit(req)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/TRUSTED_PROXY=true/);
  });
});
