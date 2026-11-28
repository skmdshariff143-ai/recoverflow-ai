import crypto from 'node:crypto';

export type TriggerAccess = 'open' | 'admin' | 'denied';

/**
 * Gate for the /trigger demo page and /api/live-trigger.
 * Outside production both stay open (route auth still applies). In production they need
 * `Authorization: Bearer <ADMIN_TRIGGER_SECRET>`; a missing or short (< 32 chars) secret always denies.
 */
const MIN_SECRET_LENGTH = 32;

export function checkTriggerAccess(req: Request): TriggerAccess {
  if (process.env.NODE_ENV !== 'production') return 'open';
  const secret = process.env.ADMIN_TRIGGER_SECRET?.trim();
  if (!secret || secret.length < MIN_SECRET_LENGTH) return 'denied';
  const header = req.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) return 'denied';
  // Hash both sides so timingSafeEqual gets equal-length buffers and the secret length does not leak.
  const given = crypto.createHash('sha256').update(header.slice(7).trim()).digest();
  const expected = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(given, expected) ? 'admin' : 'denied';
}

export function isTriggerPath(path: string): boolean {
  return ['/trigger', '/api/live-trigger'].some((p) => path === p || path.startsWith(p + '/'));
}
