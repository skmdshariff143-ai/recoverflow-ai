/**
 * Dependency-free runtime mode resolver. Kept import-free so low-level modules
 * (crypto, seed-data) can use it without pulling in the database layer.
 */

export type RuntimeMode = 'DEMO' | 'SANDBOX' | 'LIVE' | 'TEST';

export class StartupConfigurationError extends Error {
  constructor(message: string) {
    super(`[STARTUP CONFIGURATION ERROR] ${message}`);
    this.name = 'StartupConfigurationError';
  }
}

/**
 * Resolves the active runtime mode from RECOVERFLOW_RUNTIME_MODE (case-insensitive, trimmed).
 * Unset defaults to TEST under NODE_ENV=test. Under NODE_ENV=production an unset mode fails closed
 * (the passwordless DEMO default is a silent misconfiguration) unless RECOVERFLOW_ALLOW_ANON_DEMO=true
 * opts in; `next build` is exempt. Elsewhere unset defaults to DEMO. Any other value throws.
 */
export function getRuntimeMode(): RuntimeMode {
  // The browser never sees server-only env vars; durable modes exist only on the server. A `window` global
  // alone is not proof of a browser: some server libraries define one, so also require that Node is absent.
  if (typeof window !== 'undefined' && (typeof process === 'undefined' || typeof process.versions?.node === 'undefined')) return 'DEMO';
  const envMode = process.env.RECOVERFLOW_RUNTIME_MODE?.trim().toUpperCase();
  if (envMode === 'LIVE' || envMode === 'SANDBOX' || envMode === 'DEMO' || envMode === 'TEST') {
    return envMode;
  }
  if (envMode) throw new StartupConfigurationError(`Unknown RECOVERFLOW_RUNTIME_MODE '${envMode}'. Use DEMO, SANDBOX, LIVE, or TEST.`);
  if (process.env.NODE_ENV === 'test') return 'TEST';
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build' &&
    process.env.RECOVERFLOW_ALLOW_ANON_DEMO !== 'true'
  ) {
    throw new StartupConfigurationError('RECOVERFLOW_RUNTIME_MODE must be set in production (DEMO, SANDBOX, LIVE, or TEST). Set RECOVERFLOW_ALLOW_ANON_DEMO=true to opt in to the DEMO default.');
  }
  return 'DEMO';
}
