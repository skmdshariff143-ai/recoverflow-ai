import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LAST_UPDATED } from '@/lib/site';
import { metadata as landing } from '@/app/(public)/page';
import { metadata as demo } from '@/app/(public)/demo/page';
import { metadata as privacy } from '@/app/(public)/privacy/page';
import { metadata as terms } from '@/app/(public)/terms/page';
import { metadata as root } from '@/app/layout';
import { metadata as trigger } from '@/app/trigger/layout';
import { metadata as ecommerce } from '@/app/ecommerce/layout';
import manifest from '@/app/manifest';

const appDir = path.resolve(import.meta.dirname, '../../apps/web/src/app');
const read = (relative: string) => readFileSync(path.join(appDir, relative), 'utf8');

describe('landing metadata', () => {
  const title = (landing.title as { absolute: string }).absolute;

  it('uses an absolute title that names the brand exactly once', () => {
    expect(title.match(/RecoverFlow AI/g)).toHaveLength(1);
  });

  it('declares matching open graph and twitter titles and the homepage url', () => {
    expect((landing.openGraph as { title: string }).title).toBe(title);
    expect((landing.openGraph as { url: string }).url).toBe('/');
    expect((landing.twitter as { title: string }).title).toBe(title);
  });
});

describe('canonical urls', () => {
  it('are not inherited from the root layout by pages without their own', () => {
    expect(root.alternates).toBeUndefined();
  });

  it('are declared only by pages that own the url', () => {
    expect(landing.alternates?.canonical).toBe('/');
    expect(privacy.alternates?.canonical).toBe('/privacy');
    expect(terms.alternates?.canonical).toBe('/terms');
    expect(demo.alternates?.canonical).toBe('/demo');
  });
});

describe('root metadata claims', () => {
  it('has no keyword list, publisher or creator, and no "Autonomous" title', () => {
    expect(root.keywords).toBeUndefined();
    expect(root.publisher).toBeUndefined();
    expect(root.creator).toBeUndefined();
    expect(JSON.stringify(root.openGraph)).not.toMatch(/Autonomous/);
    expect(root.authors).toEqual([{ name: 'Shaik Mahammad Shariff' }]);
  });

  it('does not duplicate file-based icons with an explicit icons block', () => {
    expect(root.icons).toBeUndefined();
  });

  it('has a manifest description without unverified technical claims', () => {
    expect(manifest().description).not.toMatch(/Autonomous|cryptographic|Thompson/i);
  });
});

describe('non-public routes', () => {
  it('/trigger and /ecommerce are noindex', () => {
    for (const meta of [trigger, ecommerce]) {
      expect(meta.robots).toMatchObject({ index: false, follow: false });
    }
  });
});

describe('legal pages', () => {
  it('share one last-updated constant instead of hard-coding the date', () => {
    expect(LAST_UPDATED).toBe('October 27, 2026');
    for (const file of ['(public)/privacy/page.tsx', '(public)/terms/page.tsx', '(public)/page.tsx']) {
      const source = read(file);
      expect(source, file).toContain('LAST_UPDATED');
      expect(source, file).not.toContain("'October 27, 2026'");
    }
  });

  it('keep the privacy description under 160 characters', () => {
    expect((privacy.description ?? '').length).toBeLessThan(160);
  });
});

describe('public page text sizes', () => {
  it.each(['(public)/page.tsx', '(public)/privacy/page.tsx', '(public)/terms/page.tsx'])(
    '%s has no text smaller than text-xs',
    (file) => {
      expect(read(file)).not.toMatch(/text-\[(8|9|10|11)px\]/);
    },
  );
});
