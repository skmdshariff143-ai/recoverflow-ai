import { describe, it, expect, afterEach, vi } from 'vitest';
import { getRuntimeMode } from '../../packages/core/src/runtimeMode';

describe('round 7: a server-side window global cannot downgrade LIVE to DEMO', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('still resolves LIVE on Node when a library defines window', () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'LIVE');
    vi.stubGlobal('window', {});
    expect(getRuntimeMode()).toBe('LIVE');
  });
});
