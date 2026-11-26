import { describe, it, expect, vi, afterEach } from 'vitest';
import { PrismaDatabase, MemoryDatabase } from '@recoverflow/core';

type Prisma = ConstructorParameters<typeof PrismaDatabase>[0];

// Shared fake client: the "database" both instances talk to.
function fakePrisma() {
  const rows = new Map<string, Date | null>();
  const cartEvent = {
    updateMany: vi.fn(async ({ where, data }: { where: { id: string }; data: { takeoverUntil: Date | null } }) => {
      rows.set(where.id, data.takeoverUntil);
      return { count: 1 };
    }),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      rows.has(where.id) ? { takeoverUntil: rows.get(where.id) } : null
    ),
  };
  return { cartEvent } as unknown as Prisma;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('C1: admin takeover is persisted, not process-local', () => {
  it('a takeover set via one PrismaDatabase instance is visible from another', async () => {
    const client = fakePrisma();
    const a = new PrismaDatabase(client);
    const b = new PrismaDatabase(client);
    expect(await b.isAdminTakenOver('c1')).toBe(false);
    await a.setAdminTakeover('c1', 60_000);
    expect(await b.isAdminTakenOver('c1')).toBe(true);
    expect(await b.isAdminTakeover('c1')).toBe(true);
    expect(await b.getAdminTakeoverRemainingMs!('c1')).toBeGreaterThan(0);
    await a.removeAdminTakeover('c1');
    expect(await b.isAdminTakenOver('c1')).toBe(false);
    expect(await b.getAdminTakeoverRemainingMs!('c1')).toBe(0);
  });

  it('an expired lock is not a takeover', async () => {
    vi.useFakeTimers();
    const client = fakePrisma();
    const db = new PrismaDatabase(client);
    await db.setAdminTakeover('c1', 1000);
    expect(await db.isAdminTakenOver('c1')).toBe(true);
    vi.advanceTimersByTime(1001);
    expect(await db.isAdminTakenOver('c1')).toBe(false);
    expect(await db.getAdminTakeoverRemainingMs!('c1')).toBe(0);
  });

  it('MemoryDatabase has the same async semantics', async () => {
    vi.useFakeTimers();
    const db = new MemoryDatabase();
    expect(await db.isAdminTakenOver('c1')).toBe(false);
    await db.setAdminTakeover('c1', 1000);
    expect(await db.isAdminTakenOver('c1')).toBe(true);
    expect(await db.getAdminTakeoverRemainingMs!('c1')).toBeGreaterThan(0);
    vi.advanceTimersByTime(1001);
    expect(await db.isAdminTakenOver('c1')).toBe(false);
    await db.setAdminTakeover('c2', 1000);
    await db.removeAdminTakeover('c2');
    expect(await db.isAdminTakenOver('c2')).toBe(false);
  });
});
