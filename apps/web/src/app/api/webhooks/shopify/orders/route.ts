import { NextRequest, NextResponse } from 'next/server';
import { verifyShopifyHmac, db, globalIdempotency, getRuntimeMode } from '@recoverflow/core';
import { globalRecoveryQueue } from '@recoverflow/jobs';
import { internalErrorResponse, readBodyWithLimit, WEBHOOK_MAX_BYTES } from '@/lib/http';
import { isTestBypassAllowed } from '@/lib/apiGuards';

export async function POST(req: NextRequest) {
  try {
    const bodyRead = await readBodyWithLimit(req, WEBHOOK_MAX_BYTES);
    if (!bodyRead.ok) return bodyRead.response;
    const rawBody = bodyRead.text;
    const hmacHeader = req.headers.get('x-shopify-hmac-sha256');
    const shopDomain = req.headers.get('x-shopify-shop-domain') || '';

    // Retrieve merchant
    const mode = getRuntimeMode();
    let merchant =
      (await db.getMerchantByShopDomain(shopDomain)) ||
      (await db.getMerchantByStoreUrl(`https://${shopDomain}`));

    if (!merchant) {
      if (mode === 'DEMO' || mode === 'TEST') {
        merchant = await db.getMerchant('merchant_default_01');
      } else {
        console.warn('[Shopify Order] Unknown shop domain in LIVE/SANDBOX mode; ignoring webhook without action');
        return NextResponse.json({ received: true, ignored: true }, { status: 200 });
      }
    }

    if (!merchant) {
      return NextResponse.json({ error: 'Merchant not found' }, { status: 404 });
    }

    const isValid = verifyShopifyHmac(rawBody, hmacHeader, merchant.webhookSecret);
    const allowBypassForDemo = isTestBypassAllowed(req, 'x-recoverflow-sim');

    if (!isValid && !allowBypassForDemo) {
      return NextResponse.json({ error: 'Invalid HMAC signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const orderId = String(payload.id || payload.order_number || Date.now());
    const cartToken = payload.cart_token || payload.checkout_token;
    const customerEmail = payload.email || payload.customer?.email;
    const customerPhone = payload.phone || payload.customer?.phone;
    const totalPrice = parseFloat(payload.total_price || '0');

    // Idempotency check
    const idempotencyKey = `shopify:order:${merchant.id}:${orderId}`;
    const acquired = await globalIdempotency.acquire(idempotencyKey, 86400);
    if (!acquired) {
      return NextResponse.json({ status: 'ignored', reason: 'Order already processed' }, { status: 200 });
    }

    // Match existing cart event
    let matchedCart = null;
    if (cartToken) {
      matchedCart = await db.getCartByToken(cartToken, merchant.id);
    }
    if (!matchedCart && customerEmail) {
      matchedCart = await db.findCartByCustomerOrToken(customerEmail, merchant.id);
    }
    if (!matchedCart && customerPhone) {
      matchedCart = await db.findCartByCustomerOrToken(customerPhone, merchant.id);
    }

    if (matchedCart) {
      // Cancel pending recovery jobs in queue
      await globalRecoveryQueue.cancelPendingRecovery(matchedCart.id);

      // Attribute recovery and update cart status
      await db.updateCartStatus(matchedCart.id, 'RECOVERED', 'RECOVERED');

      return NextResponse.json({
        status: 'rehydrated_and_recovered',
        orderId,
        cartId: matchedCart.id,
        recoveredGmv: totalPrice || matchedCart.totalPrice,
      }, { status: 200 });
    }

    return NextResponse.json({
      status: 'order_recorded_no_cart_match',
      orderId,
    }, { status: 200 });
  } catch (err: unknown) {
    return internalErrorResponse('webhooks/shopify/orders', err, 'Order processing error');
  }
}
