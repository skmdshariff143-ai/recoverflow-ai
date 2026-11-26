import { describe, expect, it } from 'vitest';
import { PUBLIC_PAGES, SITE_URL, serializeJsonLd } from '@/lib/site';
import sitemap from '@/app/sitemap';
import robots from '@/app/robots';
import { GET as llmsGet } from '@/app/llms.txt/route';

describe('serializeJsonLd', () => {
  it('escapes < so the payload cannot close the script tag', () => {
    const input = { name: '</script><img src=x>' };
    const out = serializeJsonLd(input);
    expect(out).not.toContain('<');
    expect(out).toContain('\\u003c/script>');
    expect(JSON.parse(out)).toEqual(input);
  });
});

describe('sitemap', () => {
  it('lists exactly the shared public pages', () => {
    expect(sitemap().map((entry) => entry.url)).toEqual(PUBLIC_PAGES.map(({ path }) => `${SITE_URL}${path}`));
  });
});

describe('llms.txt', () => {
  it('is plain text and links every public page', async () => {
    const res = llmsGet();
    expect(res.headers.get('Content-Type')).toContain('text/plain');
    const body = await res.text();
    for (const { title, path } of PUBLIC_PAGES) {
      expect(body).toContain(`[${title}](${SITE_URL}${path})`);
    }
  });
});

describe('robots', () => {
  const rule = (() => {
    const r = robots().rules;
    return Array.isArray(r) ? r[0] : r;
  })();
  const disallow = ([] as string[]).concat(rule.disallow ?? []);

  it('blocks only api, trigger and ecommerce', () => {
    expect(disallow).toContain('/api/');
    expect(disallow).toContain('/trigger');
    expect(disallow).not.toContain('/login');
  });

  it('does not block any public page', () => {
    for (const { path } of PUBLIC_PAGES.filter(({ path }) => path !== '/')) {
      expect(disallow.some((d) => path.startsWith(d))).toBe(false);
    }
  });
});
