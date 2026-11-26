export const SITE_URL: string = (
  process.env.APP_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://recoverflow-ai-kohl.vercel.app'
).replace(/\/+$/, '');

export const SITE_NAME = 'RecoverFlow AI';
export const AUTHOR_NAME = 'Shaik Mahammad Shariff';
export const CONTACT_EMAIL = 'sk.md.shariff143@gmail.com';
export const SOURCE_URL = 'https://github.com/skmdshariff143-ai/recoverflow-ai';
export const LAST_UPDATED = 'October 27, 2026';
export const SITE_DESCRIPTION =
  'A transparent workspace for failed payments, recovery decisions, merchant policies, and accountable human review.';

export const PUBLIC_PAGES = [
  { path: '/', title: 'Home', summary: 'Overview of the product and its operating modes.' },
  { path: '/demo', title: 'Benchmark Lab', summary: 'Synthetic evaluation of scoring, policy and audit-ledger behavior.' },
  { path: '/privacy', title: 'Privacy Policy', summary: 'Data handling for the demonstration.' },
  { path: '/terms', title: 'Terms of Service', summary: 'Terms governing use of the demonstration.' },
] as const;

export const serializeJsonLd = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c');

// A page-level openGraph/twitter object replaces the root one, so the file-based
// opengraph-image / twitter-image must be repeated here for pages that set their own.
export const pageSocial = (title: string, description: string, url: string) => ({
  openGraph: {
    title,
    description,
    url,
    siteName: SITE_NAME,
    type: 'website' as const,
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: `${SITE_NAME}: failed payment recovery demo` }],
  },
  twitter: {
    card: 'summary_large_image' as const,
    title,
    description,
    images: ['/twitter-image'],
  },
});
