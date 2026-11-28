import { NextRequest, NextResponse } from 'next/server';
import { getRuntimeMode, type RuntimeMode } from '../../../packages/core/src/runtimeMode';
import { checkTriggerAccess, isTriggerPath } from './lib/triggerGate';

function resolveMode(): RuntimeMode | null {
  try {
    return getRuntimeMode();
  } catch {
    return null;
  }
}

// Evaluation routes do not have a tenant-scoped execution contract.
// New console endpoints authorize inside their own handlers as well.
export function proxy(request: NextRequest) {
  const mode = resolveMode();
  if (!mode) return NextResponse.json({ error: 'Invalid runtime configuration.' }, { status: 503 });
  // Next routes on the decoded path, so every check below must too, or /%74rigger skips the gate.
  let path: string;
  try {
    path = decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  }
  if (isTriggerPath(path) && checkTriggerAccess(request) === 'denied') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const durable = mode === 'LIVE' || mode === 'SANDBOX';
  if (durable && ['/demo', '/trigger', '/ecommerce'].some((prefix) => path === prefix || path.startsWith(prefix + '/'))) return NextResponse.redirect(new URL('/overview', request.url));
  const allowedDurableApiRoutes = [
    '/api/auth/session',
    '/api/health',
    '/api/ready',
    '/api/webhooks/razorpay',
    '/api/webhooks/shopify/checkouts',
    '/api/webhooks/shopify/orders',
    '/api/webhooks/shopify/fulfillments',
    '/api/webhooks/shopify/gdpr',
    '/api/webhooks/whatsapp',
    '/api/recovery/suppress',
    '/api/recovery/events',
  ];
  if (durable && path.startsWith('/api/') && !path.startsWith('/api/console') && !allowedDurableApiRoutes.includes(path)) {
    return NextResponse.json({ error: 'This legacy integration endpoint is available only in the isolated demo. Live provider activation requires the tenant-scoped integration rollout.' }, { status: 503 });
  }
  if (!durable && (path === '/api/razorpay/subscriptions/halt' || path.startsWith('/api/auth/shopify'))) {
    return NextResponse.json({ error: 'External provider actions are disabled in demo mode.' }, { status: 403 });
  }
  if (!durable && path === '/api/recovery/execute' && request.headers.get('x-recovery-adapter') === 'razorpay_test_mode') {
    return NextResponse.json({ error: 'Provider execution is disabled in demo mode. Use the deterministic simulator.' }, { status: 403 });
  }
  return NextResponse.next();
}
export const config = { matcher: ['/api/:path*', '/demo/:path*', '/trigger/:path*', '/ecommerce/:path*'] };
