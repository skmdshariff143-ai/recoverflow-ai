import { describe, it, expect, afterEach, vi } from 'vitest';
import { IdempotencyManager } from '../../packages/core/src/idempotency';

describe('round 7: in-memory idempotency evicts expired entries', () => {
  afterEach(() => vi.useRealTimers());

  it('drops expired keys instead of growing without bound', async () => {
    vi.useFakeTimers();
    const manager = new IdempotencyManager();
    for (let i = 0; i < 1200; i++) await manager.acquire(`k${i}`, 1);
    vi.advanceTimersByTime(2000);
    await manager.acquire('fresh', 60);
    expect((manager as unknown as { memoryStore: Map<string, unknown> }).memoryStore.size).toBe(1);
  });
});
