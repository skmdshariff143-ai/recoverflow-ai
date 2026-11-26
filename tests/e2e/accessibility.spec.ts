import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

test.describe('RecoverFlow AI — public page accessibility', () => {
  for (const route of ['/', '/login', '/privacy', '/terms']) {
    test(`${route} has no serious or critical axe violations`, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      const blocking = results.violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.html) }));
      expect(blocking).toEqual([]);
    });
  }

  test('skip link is the first tab stop and lands on the main landmark', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
  });

  test('primary CTA shows an emerald focus ring immediately, not a fade from the text colour', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const cta = page.getByRole('link', { name: 'Explore the demo' });
    await cta.focus();
    const ring = await cta.evaluate((el) => {
      const s = getComputedStyle(el);
      return { color: s.outlineColor, width: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset) };
    });
    const channels = ring.color.match(/\d+/g)!.slice(0, 3).map(Number);
    expect(channels.reduce((a, b) => a + b, 0)).toBeGreaterThan(300);
    expect(ring.width).toBeGreaterThanOrEqual(2);
    expect(ring.offset).toBeGreaterThanOrEqual(3);
  });

  test('trust table needs no horizontal scroll at 390px and stays a real table at desktop', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const table = page.locator('#built-for-control table');
    await expect(table.getByText('Failed-payment data')).toBeVisible();
    expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await table.evaluate((el) => getComputedStyle(el).display)).toBe('table');
  });
});

test.describe('RecoverFlow AI — Accessibility & ARIA Compliance Audit', () => {

  test.beforeEach(async ({ page }) => {
    await page.goto('/demo');
    await page.waitForSelector('header');
  });

  test('runs automated axe-core accessibility audit with 0 critical or serious violations', async ({ page }) => {
    // Wait for network and DOM to settle
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    if (accessibilityScanResults.violations.length > 0) {
      console.log('--- ALL AXE VIOLATIONS ---');
      for (const v of accessibilityScanResults.violations) {
        console.log(`VIOLATION: ${v.id} [${v.impact}] - ${v.description}`);
        for (const n of v.nodes) {
          console.log(`  Selector: ${n.target.join(', ')}`);
          console.log(`  HTML: ${n.html}`);
          console.log(`  Summary: ${n.failureSummary}`);
        }
      }
    }

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('ensures status badges have meaningful ARIA labels instead of color-only indicators', async ({ page }) => {
    const statusBadges = page.locator('tbody tr td span[role="status"]');
    const count = await statusBadges.count();
    expect(count).toBeGreaterThan(0);

    for (let i = 0; i < Math.min(count, 10); i++) {
      const badge = statusBadges.nth(i);
      const ariaLabel = await badge.getAttribute('aria-label');
      expect(ariaLabel).not.toBeNull();
      expect(ariaLabel!.length).toBeGreaterThan(3);
      expect(ariaLabel).toMatch(/Status:/i);
    }
  });

  test('ensures dynamic live regions (aria-live="polite") are mounted for assistive technologies', async ({ page }) => {
    const liveRegions = page.locator('[aria-live="polite"]');
    const liveCount = await liveRegions.count();
    expect(liveCount).toBeGreaterThanOrEqual(2);
  });
});
