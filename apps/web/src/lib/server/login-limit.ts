import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import { getRuntimeMode } from '../../../../../packages/core/src/data/databaseFactory';
import { ApiError } from './access';

const WINDOW_SECONDS = 900;
// Only failed sign-ins spend the budgets below. The per-IP and per-(email, IP) caps stop one source; the higher
// per-email ceiling bounds distributed guessing while a lone remote attacker cannot lock the victim out of the
// (email, other IP) buckets. ipAttempts is a high every-attempt ceiling against request floods.
const LIMITS = { ip: 30, emailIp: 10, email: 50, ipAttempts: 300 };
// getClientIp answers 'unknown' when forwarding headers are untrusted; that bucket would be shared by everyone.
const UNKNOWN_IP = 'unknown';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

interface Counter {
  get(key: string): Promise<number>;
  incr(key: string): Promise<number>;
}

const memory = new Map<string, { n: number; resetAt: number }>();
const memoryCounter: Counter = {
  async get(key) {
    const entry = memory.get(key);
    return entry && entry.resetAt > Date.now() ? entry.n : 0;
  },
  async incr(key) {
    const now = Date.now();
    const entry = memory.get(key);
    if (!entry || entry.resetAt <= now) {
      memory.set(key, { n: 1, resetAt: now + WINDOW_SECONDS * 1000 });
      return 1;
    }
    return ++entry.n;
  },
};

let redis: Redis | undefined;
async function redisCounter(): Promise<Counter> {
  if (!process.env.REDIS_URL) throw new ApiError(503, 'Sign-in requires the configured Redis service.');
  if (!redis) {
    redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 3000, enableOfflineQueue: false, lazyConnect: true });
    redis.on('error', () => {});
  }
  if (redis.status === 'wait') await redis.connect();
  const client = redis;
  return {
    get: async (key) => Number(await client.get(key)),
    incr: async (key) => Number(await client.eval(`local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ${WINDOW_SECONDS}) end; return n`, 1, key)),
  };
}

async function getCounter(): Promise<Counter> {
  const mode = getRuntimeMode();
  return mode === 'DEMO' || mode === 'TEST' ? memoryCounter : redisCounter();
}

function failureBuckets(email: string, ip: string) {
  const normalized = email.toLowerCase();
  const buckets = [{ key: `auth:login:email:${digest(normalized)}`, limit: LIMITS.email }];
  if (ip !== UNKNOWN_IP) {
    buckets.push(
      { key: `auth:login:ip:${digest(ip)}`, limit: LIMITS.ip },
      { key: `auth:login:email-ip:${digest(`${normalized}|${ip}`)}`, limit: LIMITS.emailIp },
    );
  }
  return buckets;
}

/** Rejects with 429 when a failure budget is spent or the IP floods attempts. Does not consume failure budget. */
export async function limitLogin(email: string, ip: string) {
  const tooMany = new ApiError(429, 'Too many sign-in attempts. Try again in 15 minutes.');
  const counter = await getCounter();
  if (ip !== UNKNOWN_IP && (await counter.incr(`auth:login:ip-attempts:${digest(ip)}`)) > LIMITS.ipAttempts) throw tooMany;
  for (const { key, limit } of failureBuckets(email, ip)) if ((await counter.get(key)) >= limit) throw tooMany;
}

/** Spends failure budget; call only after a wrong password, unknown user, or workspace mismatch. */
export async function recordLoginFailure(email: string, ip: string) {
  const counter = await getCounter();
  for (const { key } of failureBuckets(email, ip)) await counter.incr(key);
}
