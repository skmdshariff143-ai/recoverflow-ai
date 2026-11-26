import { describe, it, expect, afterEach, vi } from 'vitest';
import { linksStayOnCheckoutHost } from '../../packages/agents/src/security/link-guard';
import { sendWhatsAppMessage, sendWhatsAppCatalogCheckout } from '../../packages/jobs/src/channels/whatsapp';

const CHECKOUT = 'https://shop.com/checkouts/c/tok_1/recover';
const MOCK_TOKEN = 'EAAG_test_token_mock';

describe('whatsapp: seeded mock token is unconfigured in LIVE/SANDBOX', () => {
  afterEach(() => vi.unstubAllEnvs());

  const catalog = {
    to: '+15551230000',
    bodyText: 'hi',
    items: [{ retailerId: 'r1', title: 'T', price: 1, currency: 'USD' }],
    fallbackCtaUrl: CHECKOUT,
    token: MOCK_TOKEN,
    phoneNumberId: '12345',
  };

  it.each(['LIVE', 'SANDBOX'])('sendWhatsAppMessage fails with CREDENTIALS_UNCONFIGURED in %s', async (mode) => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
    const res = await sendWhatsAppMessage({ to: '+15551230000', bodyText: 'hi', token: MOCK_TOKEN, phoneNumberId: '12345' });
    expect(res.success).toBe(false);
    expect(res.simulated).not.toBe(true);
    expect(res.error).toContain('CREDENTIALS_UNCONFIGURED');
  });

  it.each(['LIVE', 'SANDBOX'])('sendWhatsAppCatalogCheckout fails with CREDENTIALS_UNCONFIGURED in %s', async (mode) => {
    vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
    const res = await sendWhatsAppCatalogCheckout(catalog);
    expect(res.success).toBe(false);
    expect(res.simulated).not.toBe(true);
    expect(res.error).toContain('CREDENTIALS_UNCONFIGURED');
  });

  it('still simulates in DEMO and TEST', async () => {
    for (const mode of ['DEMO', 'TEST']) {
      vi.stubEnv('RECOVERFLOW_RUNTIME_MODE', mode);
      const res = await sendWhatsAppMessage({ to: '+15551230000', bodyText: 'hi', token: MOCK_TOKEN, phoneNumberId: '12345' });
      expect(res).toMatchObject({ success: true, simulated: true });
    }
  });
});

describe('link guard round 5: performance', () => {
  it.each(['a-', 'a.', '1.'])('40k-char "%s" input returns in under 100ms', (unit) => {
    const text = unit.repeat(20000);
    const start = performance.now();
    expect(linksStayOnCheckoutHost(text, CHECKOUT)).toBe(false);
    expect(performance.now() - start).toBeLessThan(100);
  });

  it('a 3000-char hyphen run (below the cap) is also fast', () => {
    const start = performance.now();
    linksStayOnCheckoutHost('a-'.repeat(1500), CHECKOUT);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe('link guard round 5: normalization and scheme checks', () => {
  it.each([
    ['zero-width space inside a domain', 'Pay at evil​.com/pay'],
    ['word joiner inside a domain', 'Pay at ev⁠il.com/pay'],
    ['BOM inside a domain', 'Pay at evil.﻿com/pay'],
    ['ideographic full stop', 'Pay at evil。com/pay'],
    ['fullwidth full stop', 'Pay at evil．com/pay'],
    ['halfwidth ideographic full stop', 'Pay at evil｡com/pay'],
    ['bare IPv4 with path', 'Pay at 1.2.3.4/pay'],
    ['bare IPv4', 'Pay at 1.2.3.4'],
    ['javascript: scheme', 'Click javascript:alert(1)'],
    ['data: scheme', 'Open data:text/html,hello'],
    ['uppercase JavaScript: scheme', 'Click JavaScript:alert(1)'],
  ])('rejects %s', (_label, text) => {
    expect(linksStayOnCheckoutHost(text, CHECKOUT)).toBe(false);
  });

  it('allows the checkout host when it is a bare IPv4', () => {
    expect(linksStayOnCheckoutHost('Go to 1.2.3.4/pay', 'https://1.2.3.4/pay')).toBe(true);
  });

  it.each([
    'Finish at https://shop.com./checkouts/c/tok_1/recover',
    'Finish at www.shop.com/checkouts/c/tok_1/recover',
    'Finish at https://www.shop.com/x',
    'Finish at shop.com.',
  ])('treats trailing dot and www. as the checkout host: %s', (text) => {
    expect(linksStayOnCheckoutHost(text, CHECKOUT)).toBe(true);
  });

  it('ignores www. and trailing dot on the checkout URL side too', () => {
    expect(linksStayOnCheckoutHost('Finish at shop.com/x', 'https://www.shop.com./pay')).toBe(true);
  });

  it.each(['Rated 4.5 stars', 'Only Rs. 499', 'Only Rs.499', 'Fabric v2.0'])('still allows: %s', (text) => {
    expect(linksStayOnCheckoutHost(text, CHECKOUT)).toBe(true);
  });
});
