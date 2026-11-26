import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/components/console/WorkspaceProvider';

function respond(body: string, status: number) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));
}

describe('console api() client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns parsed JSON on success', async () => {
    respond('{"ok":1}', 200);
    await expect(api('/x')).resolves.toEqual({ ok: 1 });
  });

  it('keeps the error message from a JSON error body', async () => {
    respond('{"error":"Case is locked."}', 409);
    await expect(api('/x')).rejects.toThrow('Case is locked.');
  });

  it('turns a non-JSON 5xx page into a friendly error, not a SyntaxError', async () => {
    respond('<html>Bad gateway</html>', 502);
    const err = (await api('/x').catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(SyntaxError);
    expect(err.message).toMatch(/server/i);
  });

  it('gives a friendly error for a non-JSON 2xx body', async () => {
    respond('oops', 200);
    const err = (await api('/x').catch((e: unknown) => e)) as Error;
    expect(err).not.toBeInstanceOf(SyntaxError);
    expect(err.message).toMatch(/unexpected response/i);
  });

  it('maps 401 and 403 to sign-in and permission messages', async () => {
    respond('', 401);
    await expect(api('/x')).rejects.toThrow(/sign in/i);
    respond('', 403);
    await expect(api('/x')).rejects.toThrow(/permission/i);
  });
});
