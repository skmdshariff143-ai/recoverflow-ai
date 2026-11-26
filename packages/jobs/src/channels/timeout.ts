export const PROVIDER_TIMEOUT_MS = 10000;

/** Maps an AbortSignal.timeout rejection to a stable error code; other errors keep their message. */
export function providerErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.name === 'TimeoutError') return 'PROVIDER_TIMEOUT';
  return err instanceof Error ? err.message : fallback;
}
