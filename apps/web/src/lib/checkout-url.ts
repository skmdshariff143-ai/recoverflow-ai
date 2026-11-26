/** Dependency-free so server routes and client components can share it. */

/** Returns the URL string only when it parses as https with no credentials; otherwise null. */
export function httpsUrlOrNull(value?: string | null): string | null {
  if (!value || /[\s"'<>\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? value : null;
  } catch {
    return null;
  }
}

/** https only; host must equal one of the merchant's own hosts (any other *.myshopify.com store is rejected). */
export function isSafeCheckoutUrl(value: string, allowedHosts: string[]): boolean {
  if (!httpsUrlOrNull(value)) return false;
  const host = new URL(value).hostname.toLowerCase();
  return allowedHosts.some((h) => h.toLowerCase() === host);
}
