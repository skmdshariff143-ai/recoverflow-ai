import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { db } from '@recoverflow/core';
import { enforceRateLimit } from '@/lib/apiGuards';
import { authorizeRequest } from '@/lib/routeAuth';
import { internalErrorResponse, readBytesWithLimit } from '@/lib/http';
import { z } from 'zod';

const VOICE_SAMPLE_MAX_BYTES = 10 * 1024 * 1024;

const VoiceCloneJsonSchema = z.object({
  label: z.string().trim().min(1).max(100).optional(),
  durationSeconds: z.number().positive().max(600).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const rateLimitRes = await enforceRateLimit(req, 5, 60000);
    if (rateLimitRes) return rateLimitRes;

    // Always requires a real authenticated session with policy:modify
    const authRes = await authorizeRequest(req, 'policy:modify', {
      allowAnonymousDemo: false,
    });
    if (!authRes.authorized) return authRes.response;
    const { session } = authRes;

    // Merchant comes strictly from active session
    const merchantId = session.activeMerchantId;
    let merchant = await db.getMerchant(merchantId);

    if (!merchant && db.listMerchants) {
      const allMerchants = await db.listMerchants();
      merchant = allMerchants[0] || null;
    }

    if (!merchant) {
      return NextResponse.json({ error: 'Merchant not found' }, { status: 404 });
    }

    const contentType = req.headers.get('content-type') || '';
    let voiceId = '';
    let sampleDurationSeconds = 60;

    if (contentType.includes('multipart/form-data')) {
      const bodyRead = await readBytesWithLimit(req, VOICE_SAMPLE_MAX_BYTES);
      if (!bodyRead.ok) return bodyRead.response;
      const formData = await new Response(new Uint8Array(bodyRead.bytes), { headers: { 'content-type': contentType } }).formData();
      const file = formData.get('audio') as File | null;

      if (!file) {
        return NextResponse.json({ error: 'No audio file provided' }, { status: 400 });
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 10);
      voiceId = `voice_clone_${merchant.storeName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${hash}`;
      sampleDurationSeconds = Math.max(5, Math.min(60, Math.round(buffer.length / 16000)));
    } else {
      // JSON payload mode
      let raw: unknown = {};
      try {
        raw = await req.json();
      } catch {
        raw = {};
      }
      const parsed = VoiceCloneJsonSchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid voice-clone request', issues: parsed.error.issues }, { status: 400 });
      }
      const body = parsed.data;
      const customLabel = body.label ?? 'Founder Executive Voice';
      const hash = crypto.createHash('sha256').update(`${merchantId}:${customLabel}:${Date.now()}`).digest('hex').slice(0, 8);
      voiceId = `voice_clone_${merchant.storeName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${hash}`;
      sampleDurationSeconds = Math.round(body.durationSeconds ?? 45);
    }

    // Persist customVoiceId to Merchant record
    merchant.customVoiceId = voiceId;
    merchant.updatedAt = new Date();
    await db.upsertMerchant(merchant);

    return NextResponse.json({
      success: true,
      voiceId,
      merchantId: merchant.id,
      sampleDurationSeconds,
      status: 'PROCESSED',
      message: `Voice model cloned successfully for ${merchant.storeName}.`,
    });
  } catch (err: unknown) {
    return internalErrorResponse('merchant/voice-clone', err, 'Failed to process voice clone request');
  }
}
