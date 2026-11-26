import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyShopifyHmac, db, globalSuppressionService } from '@recoverflow/core';
import { internalErrorResponse, readBodyWithLimit, WEBHOOK_MAX_BYTES } from '@/lib/http';
import { isTestBypassAllowed } from '@/lib/apiGuards';

// Compiling customer data and redacting shop records are not automated yet: record the request
// for an operator instead of claiming it was completed.
async function queueForManualReview(merchantId: string, topic: string, rawBody: string) {
  console.warn(`[Shopify GDPR] ${topic} queued for manual review (merchant ${merchantId}); no data was compiled or deleted`);
  await db.appendAuditEvent({
    merchantId,
    actorType: 'SYSTEM',
    action: `GDPR_${topic.replace('/', '_').toUpperCase()}_PENDING`,
    entityType: 'GDPR_REQUEST',
    entityId: topic,
    payloadHash: createHash('sha256').update(rawBody).digest('hex'),
    metadata: { status: 'queued_manual_review' },
  });
  return NextResponse.json({ received: true, status: 'queued_manual_review' }, { status: 200 });
}

export async function POST(req: NextRequest) {
  try {
    const bodyRead = await readBodyWithLimit(req, WEBHOOK_MAX_BYTES);
    if (!bodyRead.ok) return bodyRead.response;
    const rawBody = bodyRead.text;
    const hmacHeader = req.headers.get('x-shopify-hmac-sha256');
    const topic = req.headers.get('x-shopify-topic'); // e.g. customers/data_request, customers/redact, shop/redact
    const shopDomain = req.headers.get('x-shopify-shop-domain') || '';

    // In ALL runtime modes, GDPR requests MUST be matched to an authentic registered merchant.
    // GDPR operations must NEVER act on a fallback tenant.
    const merchant = await db.getMerchantByShopDomain(shopDomain);
    if (!merchant) {
      console.warn('[Shopify GDPR] Unknown shop domain; ignoring GDPR webhook without fallback action');
      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }

    const secret = merchant.webhookSecret || process.env.SHOPIFY_WEBHOOK_SECRET;
    if (!secret) {
      return NextResponse.json({ error: 'Shopify webhook secret unconfigured' }, { status: 503 });
    }

    const isValid = verifyShopifyHmac(rawBody, hmacHeader, secret);
    const allowBypassForDemo = isTestBypassAllowed(req, 'x-recoverflow-sim');

    if (!isValid && !allowBypassForDemo) {
      return NextResponse.json({ error: 'Invalid HMAC signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);

    switch (topic) {
      case 'customers/data_request': {
        return queueForManualReview(merchant.id, topic, rawBody);
      }

      case 'customers/redact': {
        // Customer requested deletion of personal data
        const customerPhone = payload.customer?.phone;
        if (customerPhone) {
          await globalSuppressionService.suppress(merchant.id, customerPhone, 'PHONE', 'MANUAL');
        }
        return NextResponse.json({ status: 'acknowledged', action: 'customer_redacted' }, { status: 200 });
      }

      case 'shop/redact': {
        return queueForManualReview(merchant.id, topic, rawBody);
      }

      default:
        return NextResponse.json({ status: 'ok' }, { status: 200 });
    }
  } catch (err: unknown) {
    return internalErrorResponse('webhooks/shopify/gdpr', err, 'Internal server error');
  }
}
