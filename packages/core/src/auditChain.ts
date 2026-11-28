import crypto from 'crypto';

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

export interface AuditChainFields {
  id: string;
  merchantId?: string | null;
  actorType: string;
  action: string;
  entityId: string;
  previousHash: string;
  payloadHash: string;
  currentHash: string;
  createdAt: Date | string;
}

/** The AuditEvent hash. PrismaDatabase and MemoryDatabase both write with this. */
export function computeAuditEventHash(previousHash: string, e: { actorType: string; action: string; entityId: string; payloadHash: string }): string {
  return crypto.createHash('sha256').update(`${previousHash}:${e.actorType}:${e.action}:${e.entityId}:${e.payloadHash}`).digest('hex');
}

export interface AuditChainBreak {
  id: string;
  index: number;
  reason: 'HASH_MISMATCH' | 'BROKEN_LINK';
  expected: string;
  actual: string;
}

export interface AuditChainReport {
  valid: boolean;
  checked: number;
  breaks: AuditChainBreak[];
}

/**
 * Recomputes every hash and checks each link. Events with a merchantId chain per merchant;
 * events without one link to the newest event overall, matching how appendAuditEvent reads its head.
 */
export function verifyAuditChain(records: AuditChainFields[]): AuditChainReport {
  const sorted = [...records].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id.localeCompare(b.id));
  const headByMerchant = new Map<string, string>();
  let headOverall: string | undefined;
  const breaks: AuditChainBreak[] = [];

  sorted.forEach((r, index) => {
    const expectedPrev = (r.merchantId ? headByMerchant.get(r.merchantId) : headOverall) ?? AUDIT_GENESIS_HASH;
    if (r.previousHash !== expectedPrev) {
      breaks.push({ id: r.id, index, reason: 'BROKEN_LINK', expected: expectedPrev, actual: r.previousHash });
    }
    const recomputed = computeAuditEventHash(r.previousHash, r);
    if (recomputed !== r.currentHash) {
      breaks.push({ id: r.id, index, reason: 'HASH_MISMATCH', expected: recomputed, actual: r.currentHash });
    }
    if (r.merchantId) headByMerchant.set(r.merchantId, r.currentHash);
    headOverall = r.currentHash;
  });

  return { valid: breaks.length === 0, checked: sorted.length, breaks };
}
