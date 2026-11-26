import { PUBLIC_PAGES, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/site';

export const dynamic = 'force-static';

export function GET(): Response {
  const pageLines = PUBLIC_PAGES.map(({ title, path, summary }) => `- [${title}](${SITE_URL}${path}): ${summary}`).join('\n');
  const body = `# ${SITE_NAME}

> ${SITE_DESCRIPTION}

${SITE_NAME} is an independent demonstration project. The public demo uses synthetic data and simulated outcomes; live payment recovery is not enabled.

## Pages

${pageLines}

## Not for indexing

The authenticated merchant console and the /api/ routes are private.
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}
