import { beforeEach, describe, expect, it, vi } from 'vitest';

const ctor = vi.fn();
vi.mock('@google/genai', () => ({ GoogleGenAI: class { constructor(opts: unknown) { ctor(opts); } } }));

describe('Gemini client timeout', () => {
  beforeEach(() => { ctor.mockClear(); vi.resetModules(); process.env.GEMINI_API_KEY = 'test-key'; });

  it('configures an HTTP timeout on the shared client', async () => {
    const { getGeminiClient, GEMINI_TIMEOUT_MS } = await import('../../packages/agents/src/gemini');
    getGeminiClient();
    expect(ctor).toHaveBeenCalledWith({ apiKey: 'test-key', httpOptions: { timeout: GEMINI_TIMEOUT_MS } });
    expect(GEMINI_TIMEOUT_MS).toBe(15000);
  });
});
