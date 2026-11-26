const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s)>\]]+/gi;
// Bare dotted domains ("evil.com/pay", "bit.ly/x"). The final label must be letters only, so
// decimals ("4.5"), prices ("Rs.499") and versions ("v2.0") are not matched. Labels are capped at
// 63 chars (the DNS limit) so a long "a-a-a-" run cannot trigger quadratic backtracking.
const BARE_DOMAIN_PATTERN = /\b[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,63}\b(?:\/[^\s)>\]]*)?/gi;
// Bare IPv4 ("1.2.3.4/pay"); the final label is numeric so BARE_DOMAIN_PATTERN misses it.
const BARE_IPV4_PATTERN = /\b\d{1,3}(?:\.\d{1,3}){3}\b(?:\/[^\s)>\]]*)?/g;
const DANGEROUS_SCHEME_PATTERN = /\b(?:javascript|data):\S/i;
const ZERO_WIDTH_PATTERN = /[​-‍⁠﻿]/g;
const DOT_LOOKALIKE_PATTERN = /[。．｡]/g;
const MAX_TEXT_LENGTH = 4000;

function hostOf(link: string): string | null {
  try {
    const host = new URL(/^(?:https?:)?\/\//i.test(link) ? link : `https://${link}`).host.toLowerCase();
    return host.replace(/\.$/, '').replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** True when every link in the text (http(s), www. or bare domain/IPv4) points at the checkout URL's host. */
export function linksStayOnCheckoutHost(rawText: string, checkoutUrl: string): boolean {
  const allowedHost = hostOf(checkoutUrl);
  if (!allowedHost || rawText.length > MAX_TEXT_LENGTH) return false;
  const text = rawText.replace(ZERO_WIDTH_PATTERN, '').replace(DOT_LOOKALIKE_PATTERN, '.');
  if (DANGEROUS_SCHEME_PATTERN.test(text)) return false;
  const explicitLinks = text.match(URL_PATTERN) ?? [];
  const rest = text.replace(URL_PATTERN, ' ');
  const bareLinks = [...(rest.match(BARE_DOMAIN_PATTERN) ?? []), ...(rest.match(BARE_IPV4_PATTERN) ?? [])];
  return [...explicitLinks, ...bareLinks].every((link) => hostOf(link) === allowedHost);
}
