import { describe, it, expect } from 'vitest';
import { readBodyWithLimit } from '../../apps/web/src/lib/http';

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request('http://localhost/x', { method: 'POST', body, headers });

describe('M5: readBodyWithLimit', () => {
  it('returns the text when under the cap', async () => {
    const r = await readBodyWithLimit(post('hello'), 10);
    expect(r).toEqual({ ok: true, text: 'hello' });
  });

  it('rejects early on an oversized content-length without reading', async () => {
    const r = await readBodyWithLimit(post('hi', { 'content-length': '999999' }), 10);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(413);
  });

  it('caps the stream when content-length is missing or lies', async () => {
    const r = await readBodyWithLimit(post('x'.repeat(50), { 'content-length': '1' }), 10);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(413);
  });

  it('accepts a body exactly at the cap', async () => {
    const r = await readBodyWithLimit(post('x'.repeat(10)), 10);
    expect(r.ok).toBe(true);
  });
});
