import { describe, it, expect, afterEach, vi } from 'vitest';
import { getRuntimeMode, StartupConfigurationError } from '../../packages/core/src/runtimeMode';

describe('M9: unset runtime mode fails closed in production', () => {
  afterEach(() => vi.unstubAllEnvs());

  function production(extra: Record<string, string> = {}) {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', '');
    vi.stubEnv('RECOVERFLOW_ALLOW_ANON_DEMO', '');
    vi.stubEnv('NEXT_PHASE', '');
    for (const [k, v] of Object.entries(extra)) vi.stubEnv(k, v);
  }

  it('throws StartupConfigurationError when mode is unset in production', () => {
    production();
    expect(() => getRuntimeMode()).toThrow(StartupConfigurationError);
  });

  it('allows the DEMO default in production only with RECOVERFLOW_ALLOW_ANON_DEMO=true', () => {
    production({ RECOVERFLOW_ALLOW_ANON_DEMO: 'true' });
    expect(getRuntimeMode()).toBe('DEMO');
  });

  it('does not throw during next build', () => {
    production({ NEXT_PHASE: 'phase-production-build' });
    expect(getRuntimeMode()).toBe('DEMO');
  });

  it('an explicit mode still works in production', () => {
    production({ RECOVERFLOW_RUNTIME_MODE: 'DEMO' });
    expect(getRuntimeMode()).toBe('DEMO');
  });

  it('keeps DEMO default outside production', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', '');
    expect(getRuntimeMode()).toBe('DEMO');
  });
});

describe('browser bundle (regression: /demo crashed in production)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('does not throw when evaluated in a browser with no server env', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', '');
    vi.stubEnv('RECOVERFLOW_ALLOW_ANON_DEMO', '');
    vi.stubGlobal('window', {});
    vi.stubGlobal('process', { env: process.env, versions: {} });
    const { getRuntimeMode } = await import('../../packages/core/src/runtimeMode');
    expect(getRuntimeMode()).toBe('DEMO');
  });
});
