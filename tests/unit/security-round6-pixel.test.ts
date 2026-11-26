// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { RecoverFlowPixelTracker, type IntentTelemetrySnapshot } from '../../packages/pixel/src/tracker';

function blurField(attrs: Record<string, string>, value: string, snapshots: IntentTelemetrySnapshot[]) {
  const tracker = new RecoverFlowPixelTracker({ cartToken: 't', shopDomain: 's.myshopify.com', onIntentCaptured: (s) => snapshots.push(s) });
  const input = document.createElement('input');
  for (const [k, v] of Object.entries(attrs)) input.setAttribute(k, v);
  input.value = value;
  document.body.append(input);
  input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  tracker.destroy();
}

describe('M7: pixel field capture', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it.each([
    [{ type: 'password' }, 'hunter2@work'],
    [{ type: 'password', name: 'email' }, 'a@b.com'],
    [{ type: 'password', autocomplete: 'tel' }, '9876543210'],
    [{ type: 'text', name: 'note' }, 'mail me at a@b.com'],
    [{ type: 'text', name: 'gift_message' }, '+919876543210'],
  ])('ignores %o', (attrs, value) => {
    const snaps: IntentTelemetrySnapshot[] = [];
    blurField(attrs, value, snaps);
    expect(snaps.filter((s) => s.eventType === 'FIELD_BLUR_IDENTITY')).toHaveLength(0);
  });

  it.each([
    [{ type: 'email' }, 'a@b.com', 'customerEmail'],
    [{ type: 'text', name: 'checkout[email]' }, 'a@b.com', 'customerEmail'],
    [{ type: 'text', autocomplete: 'email' }, 'a@b.com', 'customerEmail'],
    [{ type: 'tel' }, '+919876543210', 'customerPhone'],
    [{ type: 'text', name: 'phone' }, '9876543210', 'customerPhone'],
  ])('captures %o', (attrs, value, key) => {
    const snaps: IntentTelemetrySnapshot[] = [];
    blurField(attrs, value, snaps);
    const hit = snaps.find((s) => s.eventType === 'FIELD_BLUR_IDENTITY');
    expect(hit?.[key as 'customerEmail']).toBe(value);
  });
});
