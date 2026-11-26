import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../packages/jobs/src/channels/timeout', async (orig) => ({ ...(await orig<typeof import('../../packages/jobs/src/channels/timeout')>()), PROVIDER_TIMEOUT_MS: 20 }));

function hangingFetch() {
  return vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_res, rej) => {
    init?.signal?.addEventListener('abort', () => rej(init.signal!.reason));
  }));
}

describe('channel provider timeouts', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('WhatsApp text send returns PROVIDER_TIMEOUT when the API hangs', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubGlobal('fetch', hangingFetch());
    const { sendWhatsAppMessage } = await import('../../packages/jobs/src/channels/whatsapp');
    const result = await sendWhatsAppMessage({ to: '+15550001111', bodyText: 'hi', token: 'real-token', phoneNumberId: '123' });
    expect(result).toMatchObject({ success: false, error: 'PROVIDER_TIMEOUT' });
  });

  it('WhatsApp catalog send returns PROVIDER_TIMEOUT when the API hangs', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubGlobal('fetch', hangingFetch());
    const { sendWhatsAppCatalogCheckout } = await import('../../packages/jobs/src/channels/whatsapp');
    const result = await sendWhatsAppCatalogCheckout({ to: '+15550001111', bodyText: 'hi', items: [{ id: 'p1', title: 'T', price: 1, currency: 'USD', imageUrl: '' }], token: 'real-token', phoneNumberId: '123' } as never);
    expect(result).toMatchObject({ success: false, error: 'PROVIDER_TIMEOUT' });
  });

  it('Resend email returns PROVIDER_TIMEOUT when the API hangs', async () => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', 'TEST');
    vi.stubGlobal('fetch', hangingFetch());
    const { sendCartRecoveryEmail } = await import('../../packages/jobs/src/channels/resend');
    const result = await sendCartRecoveryEmail({ to: 'a@b.co', storeName: 'S', customerName: 'C', items: [], totalPrice: 10, currency: 'USD', checkoutUrl: 'https://x.test', apiKey: 're_real' } as never);
    expect(result).toMatchObject({ success: false, error: 'PROVIDER_TIMEOUT' });
  });
});
