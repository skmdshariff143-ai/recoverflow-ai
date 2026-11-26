import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calculateNextContactTime,
  getLocalTimeParts,
  isInsideQuietHours,
} from '@recoverflow/core';
import type { QuietHoursWindow } from '@recoverflow/core';

// Oracle: the original implementation, constructing a fresh formatter every call.
function refParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date);
  const find = (type: string) => {
    const p = parts.find((pt) => pt.type === type);
    return p ? parseInt(p.value, 10) : 0;
  };
  return {
    year: find('year'),
    month: find('month'),
    day: find('day'),
    hour: find('hour'),
    minute: find('minute'),
  };
}

function refInside(date: Date, w: QuietHoursWindow): boolean {
  try {
    const { hour } = refParts(date, w.timezone);
    if (w.start === w.end) return false;
    if (w.start < w.end) return hour >= w.start && hour < w.end;
    return hour >= w.start || hour < w.end;
  } catch {
    const hour = date.getUTCHours();
    if (w.start < w.end) return hour >= w.start && hour < w.end;
    return hour >= w.start || hour < w.end;
  }
}

function refNext(current: Date, w: QuietHoursWindow): Date {
  if (!refInside(current, w)) return new Date(current.getTime());
  const step = 15 * 60 * 1000;
  let c = new Date(current.getTime() + step);
  const max = current.getTime() + 25 * 60 * 60 * 1000;
  while (c.getTime() <= max) {
    if (!refInside(c, w)) return c;
    c = new Date(c.getTime() + step);
  }
  return new Date(current.getTime() + 8 * 60 * 60 * 1000);
}

const VALID_ZONES = ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'UTC', 'Australia/Sydney'];
const ALL_ZONES = [...VALID_ZONES, 'Not/AZone', undefined as unknown as string];
const INSTANTS = [
  '2026-01-01T00:00:00Z',
  '2026-03-08T06:59:00Z', // US DST start eve
  '2026-03-08T07:30:00Z',
  '2026-03-29T00:59:00Z', // UK DST start
  '2026-03-29T01:00:00Z',
  '2026-04-04T15:59:00Z', // Sydney DST end
  '2026-04-04T16:30:00Z',
  '2026-06-15T12:00:00Z',
  '2026-10-04T15:59:00Z', // Sydney DST start
  '2026-10-04T16:00:00Z',
  '2026-10-25T00:59:00Z', // UK DST end
  '2026-10-25T01:30:00Z',
  '2026-11-01T05:30:00Z', // US DST end
  '2026-11-01T06:30:00Z',
  '2026-12-31T23:59:00Z',
  '2026-12-31T18:29:00Z', // Kolkata midnight
  '2026-12-31T18:30:00Z',
  '2026-07-01T04:00:00Z',
  '2026-09-09T21:45:00Z',
  '2028-02-29T23:15:00Z',
].map((s) => new Date(s));
const WINDOWS = [
  { start: 22, end: 7 },
  { start: 13, end: 16 },
];

describe('quietHours formatter cache', () => {
  afterEach(() => vi.restoreAllMocks());

  it('getLocalTimeParts matches the fresh-formatter oracle', () => {
    for (const tz of ALL_ZONES) {
      for (const d of INSTANTS) {
        let expected: unknown;
        let actual: unknown;
        try { expected = refParts(d, tz); } catch (e) { expected = (e as Error).name; }
        try { actual = getLocalTimeParts(d, tz); } catch (e) { actual = (e as Error).name; }
        expect(actual).toEqual(expected);
      }
    }
  });

  it('isInsideQuietHours and calculateNextContactTime match the oracle', () => {
    for (const tz of ALL_ZONES) {
      for (const win of WINDOWS) {
        const w: QuietHoursWindow = { ...win, timezone: tz };
        for (const d of INSTANTS) {
          expect(isInsideQuietHours(d, w)).toBe(refInside(d, w));
          expect(calculateNextContactTime(d, w).getTime()).toBe(refNext(d, w).getTime());
        }
      }
    }
  });

  it('constructs at most one formatter per distinct valid timezone', async () => {
    vi.resetModules();
    const { calculateNextContactTime } = await import('../../packages/core/src/quietHours');
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    for (let i = 0; i < 5; i++) {
      for (const tz of VALID_ZONES) {
        const w: QuietHoursWindow = { start: 22, end: 7, timezone: tz };
        for (const d of INSTANTS) calculateNextContactTime(d, w);
      }
    }
    expect(spy.mock.calls.length).toBe(VALID_ZONES.length);
  });
});
