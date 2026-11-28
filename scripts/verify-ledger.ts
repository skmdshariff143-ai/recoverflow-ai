/**
 * Verifies the AuditEvent hash chain: recomputes each SHA-256 hash in order and checks every link.
 *
 *   npm run verify:ledger                      # reads AuditEvent from DATABASE_URL
 *   npm run verify:ledger -- --file dump.json  # offline: a JSON array of AuditEvent rows
 *   npm run verify:ledger -- --merchant <id>   # one merchant's chain only
 *
 * Exit 0 when the chain is intact, 1 on tampering or any error (fails closed).
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { verifyAuditChain, type AuditChainFields } from '../packages/core/src/auditChain';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function loadRecords(): Promise<AuditChainFields[]> {
  const file = arg('--file');
  const merchantId = arg('--merchant');
  if (file) {
    const rows = JSON.parse(readFileSync(file, 'utf8')) as AuditChainFields[];
    if (!Array.isArray(rows)) throw new Error('--file must contain a JSON array of AuditEvent rows.');
    return merchantId ? rows.filter((r) => r.merchantId === merchantId) : rows;
  }
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL, or pass --file <dump.json>.');
  const prisma = new PrismaClient();
  try {
    // Null-merchant events link to the newest event of any merchant, so a --merchant run
    // checks only that merchant's own chain and only when no null-merchant events are interleaved.
    return await prisma.auditEvent.findMany({
      where: merchantId ? { merchantId } : undefined,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, merchantId: true, actorType: true, action: true, entityId: true, previousHash: true, payloadHash: true, currentHash: true, createdAt: true },
    });
  } finally {
    await prisma.$disconnect();
  }
}

async function main(): Promise<number> {
  const records = await loadRecords();
  const report = verifyAuditChain(records);
  if (report.valid) {
    console.log(`Ledger OK: ${report.checked} events, chain intact.`);
    return 0;
  }
  console.error(`Ledger TAMPERED: ${report.breaks.length} break(s) in ${report.checked} events.`);
  for (const b of report.breaks.slice(0, 20)) {
    console.error(`  #${b.index} ${b.id} ${b.reason}: expected ${b.expected}, found ${b.actual}`);
  }
  return 1;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(`Ledger verification failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
