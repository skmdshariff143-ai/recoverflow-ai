import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRazorpaySubscriptionsLive } from '../../packages/core/src/adapters/razorpaySubscriptionSync';

describe('Razorpay subscription sync timeout', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('aborts a hanging Razorpay call after 10s and returns the failure result', async () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(20));
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(init.signal!.reason));
    })));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await fetchRazorpaySubscriptionsLive({ keyId: 'rzp_test_x', keySecret: 's', fetchPlans: false });

    expect(spy).toHaveBeenCalledWith(10000);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/PROVIDER_TIMEOUT/);
  });
});
