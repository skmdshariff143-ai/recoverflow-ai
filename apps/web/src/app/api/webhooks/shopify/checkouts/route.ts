import { NextRequest, NextResponse } from 'next/server';
import {
  verifyShopifyHmac,
  globalIdempotency,
  globalSuppressionService,
  db,
  getRuntimeMode,
  type CartEvent,
  type CartItem,
  type AbandonmentType,
} from '@recoverflow/core';
import { globalRecoveryQueue } from '@recoverflow/jobs';
import { internalErrorResponse, readBodyWithLimit, WEBHOOK_MAX_BYTES } from '@/lib/http';
import { isTestBypassAllowed } from '@/lib/apiGuards';
import { isSafeCheckoutUrl } from '@/lib/checkout-url';

export async function POST(req: NextRequest) {
  let acquiredKey: string | null = null;
  try {
    const bodyRead = await readBodyWithLimit(req, WEBHOOK_MAX_BYTES);
    if (!bodyRead.ok) return bodyRead.response;
    const rawBody = bodyRead.text;
    const hmacHeader = req.headers.get('x-shopify-hmac-sha256');
    const storeDomain = req.headers.get('x-shopify-shop-domain') || 'aurora-apparel.myshopify.com';

    // Retrieve merchant
    const mode = getRuntimeMode();
    let merchant =
      (await db.getMerchantByStoreUrl(`https://${storeDomain}`)) ||
      (await db.getMerchantByShopDomain(storeDomain));

    if (!merchant) {
      if (mode === 'DEMO' || mode === 'TEST') {
        merchant = await db.getMerchant('merchant_default_01');
      } else {
        console.warn('[Shopify Checkout] Unknown shop domain in LIVE/SANDBOX mode; ignoring webhook without action');
        return NextResponse.json({ received: true, ignored: true }, { status: 200 });
      }
    }

    if (!merchant) {
      return NextResponse.json({ error: 'Merchant not registered' }, { status: 404 });
    }

    // Verify HMAC
    const isAuthentic = verifyShopifyHmac(rawBody, hmacHeader, merchant.webhookSecret);
    const allowBypassForDemo = isTestBypassAllowed(req, 'x-recoverflow-sim');

    if (!isAuthentic && !allowBypassForDemo) {
      return NextResponse.json({ error: 'Invalid HMAC signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const cartToken = payload.token || payload.cart_token || `shpfy_${Date.now()}`;

    // cartToken is globally unique: never let one tenant overwrite another tenant's cart
    const existingCart = await db.getCartByToken(cartToken);
    if (existingCart && existingCart.merchantId !== merchant.id) {
      console.warn('[Shopify Checkout] cartToken belongs to another merchant; ignoring');
      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }

    // Idempotency check
    const idempotencyKey = `shopify:checkout:${merchant.id}:${cartToken}:${payload.updated_at || 'initial'}`;
    const acquired = await globalIdempotency.acquire(idempotencyKey, 86400);

    if (!acquired) {
      return NextResponse.json(
        { status: 'ignored', reason: 'Duplicate event already in flight' },
        { status: 200 }
      );
    }
    acquiredKey = idempotencyKey;

    // Determine Abandonment Type
    let abandonmentType: AbandonmentType = 'CHECKOUT_STEP';
    if (payload.payment_gateway_names?.length === 0 || payload.gateway === 'failed' || payload.error_code) {
      abandonmentType = 'PAYMENT_FAILED';
    }

    // Parse items
    const items: CartItem[] = (payload.line_items || []).map((li: Record<string, unknown>, idx: number) => ({
      id: String(li.id || `item_${idx}`),
      title: (li.title as string) || 'Product',
      variantTitle: li.variant_title as string | undefined,
      price: parseFloat(String(li.price || '0')),
      quantity: Number(li.quantity || 1),
      imageUrl: (li.image_url as string) || 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?w=400',
      productUrl: li.product_id ? `${merchant.storeUrl}/products/${li.product_id}` : merchant.storeUrl,
    }));

    const customerPhone = payload.customer?.phone || payload.phone || payload.shipping_address?.phone;
    const customerEmail = payload.customer?.email || payload.email;
    const customerName = payload.customer
      ? `${payload.customer.first_name || ''} ${payload.customer.last_name || ''}`.trim()
      : undefined;

    // Suppression list check
    if (customerPhone) {
      const isSuppressed = await globalSuppressionService.isSuppressed(merchant.id, customerPhone, 'PHONE');
      if (isSuppressed) {
        return NextResponse.json(
          { status: 'suppressed', reason: 'Customer phone opted-out' },
          { status: 200 }
        );
      }
    }

    const defaultCheckoutUrl = `${merchant.storeUrl}/checkouts/c/${cartToken}/recover`;
    const merchantHost = (() => { try { return new URL(merchant.storeUrl).hostname; } catch { return ''; } })();
    const suppliedUrl = payload.abandoned_checkout_url;
    const checkoutUrl = typeof suppliedUrl === 'string' && isSafeCheckoutUrl(suppliedUrl, [merchant.shopDomain ?? '', merchantHost])
      ? suppliedUrl
      : defaultCheckoutUrl;

    const cartEvent: CartEvent = {
      id: `cart_evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      cartToken,
      merchantId: merchant.id,
      customerPhone,
      customerEmail,
      customerName: customerName || 'Valued Shopper',
      currency: payload.currency || 'USD',
      totalPrice: parseFloat(payload.total_price || '0') || 0,
      items: items.length > 0 ? items : [
        {
          id: 'item_sample',
          title: 'Signature Atelier Collection Item',
          price: parseFloat(payload.total_price || '150'),
          quantity: 1,
        },
      ],
      status: 'ABANDONED',
      abandonmentType,
      recoveryStage: 'QUEUED',
      checkoutUrl,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // An update keeps the stored id, so schedule on the returned id, not the fresh one above.
    const saved = await db.upsertCartEvent(cartEvent);

    // Schedule recovery job
    const scheduled = await globalRecoveryQueue.scheduleRecovery(
      saved.id,
      abandonmentType,
      allowBypassForDemo ? 100 : undefined // Immediate execution for demo simulation
    );

    return NextResponse.json({
      status: 'queued',
      cartEventId: saved.id,
      abandonmentType,
      scheduledDelayMs: scheduled.delayMs,
    });
  } catch (err: unknown) {
    // Release so Shopify's retry of this failed delivery is processed, not dropped as a duplicate for 24h.
    if (acquiredKey) globalIdempotency.release(acquiredKey);
    return internalErrorResponse('webhooks/shopify/checkouts', err, 'Internal server error');
  }
}
