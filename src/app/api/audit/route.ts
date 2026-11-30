import { NextResponse } from 'next/server';
import { after } from 'next/server';
import { nanoid } from 'nanoid';
import { setAuditRecord, getRedis, runAudit } from '@/lib/audit/pipeline';
import { checkAuditRateLimit } from '@/lib/audit/rate-limit';
import { extractBrandFromUrl, normalizeAuditUrl, normalizeBrandName } from '@/lib/audit/extract-brand';
import { deliverAuditLead } from '@/lib/audit/lead-delivery';
import type { AuditRecord } from '@/lib/audit/types';
import { extractClientIp } from '@/lib/client-ip';
import { readRequestCountry } from '@/lib/consent';

/** Match pipeline.ts's ~230s soft deadline so after() has room to finish scoring and persist. */
export const maxDuration = 300;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 320;
const MAX_CONTACT_NAME_LENGTH = 120;
const IDEMPOTENCY_TTL_SECONDS = 120;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { url, email, contactName } = body;

    // ─── Validation (trim before checking) ────────────────────────
    if (typeof url !== 'string' || typeof email !== 'string') {
      return NextResponse.json(
        { error: 'url and email are required' },
        { status: 400 },
      );
    }

    const trimmedUrl = url.trim();
    const trimmedEmail = email.trim();
    if (!trimmedUrl || !trimmedEmail) {
      return NextResponse.json(
        { error: 'url and email are required' },
        { status: 400 },
      );
    }

    if (trimmedEmail.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(trimmedEmail)) {
      return NextResponse.json(
        { error: 'Invalid email address' },
        { status: 400 },
      );
    }

    const normalizedUrl = normalizeAuditUrl(trimmedUrl);
    if (!normalizedUrl) {
      return NextResponse.json(
        { error: 'Invalid website URL' },
        { status: 400 },
      );
    }

    const normalizedEmail = trimmedEmail.toLowerCase();
    const normalizedContactName =
      typeof contactName === 'string'
        ? contactName.trim().slice(0, MAX_CONTACT_NAME_LENGTH) || undefined
        : undefined;

    // ─── Idempotency pre-check (before rate limiting) ─────────────
    // Retries and double-clicks for the same normalized url+email inside the
    // 120s window hand back the existing audit id without consuming rate-limit
    // quota or re-running brand extraction. Fails open if Redis is unavailable.
    const idempotencyKey = `audit:idempotency:${normalizedUrl.toLowerCase()}:${normalizedEmail}`;
    try {
      const redis = await getRedis();
      const existingId = await redis.get(idempotencyKey);
      if (existingId) {
        return NextResponse.json({ id: existingId }, { status: 200 });
      }
    } catch (err) {
      console.warn('[API] Idempotency pre-check failed, proceeding normally:', err);
    }

    // ─── Extract brand from the URL (before rate limiting) ────────
    // Resolve brand before rate limiting so any invalid-domain 400 never
    // consumes per-IP quota. The extractor pulls from JSON-LD Organization →
    // og:site_name → <title> → domain-fallback.
    let extracted = await extractBrandFromUrl(normalizedUrl);
    if (!extracted) {
      return NextResponse.json(
        { error: 'Could not resolve that URL. Check the domain and try again.' },
        { status: 400 },
      );
    }

    // ─── Rate Limiting ────────────────────────────────────────────
    // Null IP skips the per-IP counter instead of pooling all unknown-IP visitors;
    // the global safety cap still bounds total DataForSEO spend.
    const ip = extractClientIp(request.headers);
    const rateLimitError = await checkAuditRateLimit(ip, getRedis);
    if (rateLimitError) {
      return NextResponse.json(
        { error: rateLimitError },
        { status: 429 },
      );
    }

    // ─── Claim idempotency lock (guards simultaneous double-clicks) ─
    const id = nanoid(12);
    try {
      const redis = await getRedis();
      const lockAcquired = await redis.set(idempotencyKey, id, { NX: true, EX: IDEMPOTENCY_TTL_SECONDS });
      if (!lockAcquired) {
        const existingId = await redis.get(idempotencyKey);
        if (existingId) {
          return NextResponse.json({ id: existingId }, { status: 200 });
        }
      }
    } catch (err) {
      console.warn('[API] Idempotency lock failed, proceeding normally:', err);
    }

    // If the site blocked our fetch and we fell back to the domain root,
    // ask Haiku to split concatenated multi-word brands (warbyparker → "Warby Parker").
    // Fails silently — worst case we keep the domain-root name.
    if (extracted.source === 'domain-fallback') {
      try {
        extracted = await normalizeBrandName(extracted);
      } catch (err) {
        console.warn('[API] Brand normalization failed, keeping fallback name:', err);
      }
    }

    // ─── Create Audit Record ──────────────────────────────────────
    const record: AuditRecord = {
      id,
      input: {
        url: normalizedUrl,
        email: normalizedEmail,
        companyName: extracted.name,
        ...(normalizedContactName ? { contactName: normalizedContactName } : {}),
        brandSource: extracted.source,
      },
      status: 'processing',
      progress: 0,
      currentPhase: 'Starting audit...',
      createdAt: new Date().toISOString(),
    };

    await setAuditRecord(record);

    const country = readRequestCountry(request.headers);

    // ─── Deliver Lead & Fire Background Processing ────────────────
    // Deliver the prospect's details to Slack and first-party server PostHog
    // before running the long audit pipeline so leads never expire silently in
    // Redis or get dropped by EEA/adblocker client scripts.
    after(async () => {
      await deliverAuditLead({
        auditId: id,
        email: normalizedEmail,
        contactName: normalizedContactName,
        companyName: extracted.name,
        url: normalizedUrl,
        country,
      });
      await runAudit(id);
    });

    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    console.error('[API] POST /api/audit error:', err);
    return NextResponse.json(
      { error: 'Failed to create audit' },
      { status: 500 },
    );
  }
}
