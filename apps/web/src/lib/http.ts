import { NextResponse } from 'next/server';
import { getRuntimeMode, StartupConfigurationError } from '@recoverflow/core';

/**
 * Forwarding headers are client-controllable unless a trusted proxy overwrites them, so they are
 * honoured only on Vercel or with TRUSTED_PROXY=true; otherwise the answer is 'unknown' and callers
 * must skip per-IP buckets (LIVE/SANDBOX refuse to run in that state).
 * With TRUSTED_PROXY=true, X-Forwarded-For is read TRUSTED_PROXY_HOPS entries (default 1) from the
 * right: the entry appended by the first proxy we trust. Never the leftmost, which the client controls.
 */
export function getClientIp(req: Request): string {
  if (!process.env.VERCEL && process.env.TRUSTED_PROXY !== 'true') {
    const mode = getRuntimeMode();
    if ((mode === 'LIVE' || mode === 'SANDBOX') && process.env.NEXT_PHASE !== 'phase-production-build') {
      throw new StartupConfigurationError('Set TRUSTED_PROXY=true (behind a proxy that overwrites X-Forwarded-For) or run on Vercel; without it every client shares one rate-limit identity.');
    }
    return 'unknown';
  }
  const vercelForwarded = req.headers.get('x-vercel-forwarded-for');
  if (vercelForwarded && vercelForwarded.trim().length > 0) {
    return vercelForwarded.trim();
  }

  const realIp = req.headers.get('x-real-ip');
  if (realIp && realIp.trim().length > 0) {
    return realIp.trim();
  }

  const parts = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const hops = Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? '', 10);
  return parts[parts.length - (hops >= 1 ? hops : 1)] ?? 'unknown';
}

/**
 * Logs the error server-side and returns a generic 500 error response
 * that never leaks stack traces or internal implementation details.
 */
export function internalErrorResponse(
  label: string,
  err: unknown,
  publicMessage = 'An unexpected internal server error occurred.'
): NextResponse {
  console.error(`[${label}] Internal error:`, err);
  return NextResponse.json(
    { error: publicMessage },
    { status: 500 }
  );
}

export const WEBHOOK_MAX_BYTES = 1024 * 1024;

export type BodyBytesResult = { ok: true; bytes: Buffer } | { ok: false; response: NextResponse };
export type BodyReadResult = { ok: true; text: string } | { ok: false; response: NextResponse };

/**
 * Reads a request body, answering 413 when it exceeds maxBytes. Checks content-length first,
 * then caps the stream so a missing or understated header cannot force an unbounded read.
 */
export async function readBytesWithLimit(req: Request, maxBytes: number): Promise<BodyBytesResult> {
  const tooLarge = (): BodyBytesResult => ({ ok: false, response: NextResponse.json({ error: 'Payload too large' }, { status: 413 }) });
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge();
  if (!req.body) return { ok: true, bytes: Buffer.alloc(0) };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      // Not cancelled on purpose: cancelling a Request body makes undici raise an unhandled 'stream already closed'.
      return tooLarge();
    }
    chunks.push(value);
  }
  return { ok: true, bytes: Buffer.concat(chunks) };
}

export async function readBodyWithLimit(req: Request, maxBytes: number): Promise<BodyReadResult> {
  const result = await readBytesWithLimit(req, maxBytes);
  return result.ok ? { ok: true, text: result.bytes.toString('utf8') } : result;
}
