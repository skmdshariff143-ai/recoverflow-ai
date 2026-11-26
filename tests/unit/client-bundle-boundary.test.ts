import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const WEB_SRC = path.join(ROOT, 'apps/web/src');
const CORE_INDEX = path.join(ROOT, 'packages/core/src/index.ts');
const BARRELS = ['@recoverflow/core', '@recoverflow/agents', '@recoverflow/jobs'];
const EXTS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

interface Imp { spec: string; typeOnly: boolean }

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function parseImports(src: string): Imp[] {
  const out: Imp[] = [];
  const re = /(?:^|\n)\s*(import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of stripComments(src).matchAll(re)) {
    if (m[4]) {
      const clause = m[3].trim();
      let typeOnly = !!m[2];
      const list = clause.match(/^\{([\s\S]*)\}$/);
      if (!typeOnly && list) {
        const specs = list[1].split(',').map((s) => s.trim()).filter(Boolean);
        typeOnly = specs.length > 0 && specs.every((s) => s.startsWith('type '));
      }
      out.push({ spec: m[4], typeOnly });
    } else out.push({ spec: m[5] ?? m[6], typeOnly: false });
  }
  return out;
}

function resolveFile(base: string): string | null {
  for (const ext of EXTS) {
    const p = base + ext;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

function isUseClient(src: string): boolean {
  const first = stripComments(src).trimStart();
  return /^(['"])use client\1/.test(first);
}

describe('client bundle boundary', () => {
  it('client-reachable web files make no value imports from bare workspace barrels', () => {
    const seen = new Set<string>();
    const offenders = new Set<string>();
    const queue = walk(WEB_SRC).filter((f) => isUseClient(fs.readFileSync(f, 'utf8')));
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const imp of parseImports(fs.readFileSync(file, 'utf8'))) {
        if (BARRELS.includes(imp.spec)) {
          if (!imp.typeOnly) offenders.add(path.relative(ROOT, file));
          continue;
        }
        let base: string | null = null;
        if (imp.spec.startsWith('@/')) base = path.join(WEB_SRC, imp.spec.slice(2));
        else if (imp.spec.startsWith('.')) base = path.resolve(path.dirname(file), imp.spec);
        const resolved = base && resolveFile(base);
        if (resolved && resolved.startsWith(WEB_SRC)) queue.push(resolved);
      }
    }
    expect([...offenders].sort()).toEqual([]);
  });

  it('client entries do not reach the DB, auth or provider layers', () => {
    const forbidden = [
      'core/src/index.ts', 'core/src/db.ts', 'core/src/auth.ts', 'core/src/data/index.ts',
      'core/src/data/databaseFactory.ts', 'core/src/data/PrismaDatabase.ts',
      'core/src/data/MemoryDatabase.ts', 'core/src/data/postgresTestHarness.ts',
      'core/src/liveWebhookStore.ts', 'core/src/rateLimiter.ts', 'core/src/subscriptionStore.ts',
      'agents/src/index.ts', 'agents/src/gemini.ts',
    ].map((f) => path.join(ROOT, 'packages', f));
    const forbiddenPkgs = ['@prisma/client', 'ioredis', 'bullmq', '@google/genai'];
    const seen = new Set<string>();
    const bad: string[] = [];
    const queue = [
      path.join(ROOT, 'packages/core/src/client.ts'),
      path.join(ROOT, 'packages/agents/src/client.ts'),
    ];
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (forbidden.includes(file)) bad.push(`file ${path.relative(ROOT, file)}`);
      for (const imp of parseImports(fs.readFileSync(file, 'utf8'))) {
        if (imp.typeOnly) continue;
        if (forbiddenPkgs.some((p) => imp.spec === p || imp.spec.startsWith(p + '/'))) {
          bad.push(`${path.relative(ROOT, file)} imports ${imp.spec}`);
          continue;
        }
        const base = imp.spec === '@recoverflow/core' ? CORE_INDEX
          : imp.spec.startsWith('.') ? path.resolve(path.dirname(file), imp.spec) : null;
        const resolved = base && resolveFile(base);
        if (resolved) queue.push(resolved);
      }
    }
    expect(bad.sort()).toEqual([]);
  });
});
