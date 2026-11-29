import { NextResponse } from 'next/server';
import { after } from 'next/server';
import { nanoid } from 'nanoid';
import { setAuditRecord, getRedis, runAudit } from '@/lib/audit/pipeline';
import { checkAuditRateLimit } from '@/lib/audit/rate-limit';
import { extractBrandFromUrl, normalizeBrandName } from '@/lib/audit/extract-brand';
import { deliverAuditLead, readConsentFromHeaders } from '@/lib/audit/lead-delivery';
import type { AuditRecord } from '@/lib/audit/types';
import { extractClientIp } from '@/lib/client-ip';

/** Match pipeline.ts's ~230s soft deadline so after() has room to finish scoring and persist. */
export const maxDuration = 300;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/.*)?$/i;
const MAX_CONTACT_NAME_LENGTH = 120;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { url, email, contactName } = body;

    // ─── Validation ───────────────────────────────────────────────
    if (!url || !email) {
      return NextResponse.json(
        { error: 'url and email are required' },
        { status: 400 },
      );
    }

    if (typeof url !== 'string' || typeof email !== 'string' || url.length > 2048 || email.length > 320) {
      return NextResponse.json(
        { error: 'Invalid website URL' },
        { status: 400 },
      );
    }

    if (!EMAIL_RE.test(email)) {
      return NextResponse.json(
        { error: 'Invalid email address' },
        { status: 400 },
      );
    }

    if (!URL_RE.test(url)) {
      return NextResponse.json(
        { error: 'Invalid website URL' },
        { status: 400 },
      );
    }

    // ─── Rate Limiting ──────────────────────────────────────────
    const ip = extractClientIp(request.headers) ?? 'unknown';

    const rateLimitError = await checkAuditRateLimit(ip, getRedis);
    if (rateLimitError) {
      return NextResponse.json(
        { error: rateLimitError },
        { status: 429 },
      );
    }

    // ─── Normalize URL ────────────────────────────────────────────
    let normalizedUrl = url.trim();
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedContactName =
      typeof contactName === 'string'
        ? contactName.trim().slice(0, MAX_CONTACT_NAME_LENGTH) || undefined
        : undefined;

    // ─── Idempotency (double-submit / retry guard) ─────────────────
    // A fresh nanoid + full paid pipeline runs on every POST, so a network
    // retry or a double-click would otherwise kick off two audits for the
    // same url+email. Claim a short-lived lock keyed on the normalized
    // input; if someone already claimed it in the last ~2 minutes, hand back
    // their audit id instead of starting a new run. Fails OPEN here only —
    // this is a cost nicety, not a security control, so a Redis hiccup
    // should never block a real submission.
    const idempotencyKey = `audit:idempotency:${normalizedUrl.toLowerCase()}:${normalizedEmail}`;
    const id = nanoid(12);
    try {
      const redis = await getRedis();
      const lockAcquired = await redis.set(idempotencyKey, id, { NX: true, EX: 120 });
      if (!lockAcquired) {
        const existingId = await redis.get(idempotencyKey);
        if (existingId) {
          return NextResponse.json({ id: existingId }, { status: 200 });
        }
      }
    } catch (err) {
      console.warn('[API] Idempotency check failed, proceeding normally:', err);
    }

    // ─── Extract brand from the URL ───────────────────────────────
    // This replaces the user-typed companyName + industry fields.
    // The extractor pulls from JSON-LD Organization → og:site_name → <title> → domain.
    let extracted = await extractBrandFromUrl(normalizedUrl);
    if (!extracted) {
      return NextResponse.json(
        { error: 'Could not resolve that URL. Check the domain and try again.' },
        { status: 400 },
      );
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
    // `id` was already generated above to seed the idempotency lock.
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

    const { country, consentCookie, secGpc } = readConsentFromHeaders(request.headers);

    // ─── Deliver Lead & Fire Background Processing ────────────────
    // Deliver the prospect's details to Slack (and server-side PostHog when
    // permitted) before running the long audit pipeline so leads never expire
    // silently in Redis or get dropped by EEA/adblocker client scripts.
    after(async () => {
      await deliverAuditLead({
        auditId: id,
        email: normalizedEmail,
        contactName: normalizedContactName,
        companyName: extracted.name,
        url: normalizedUrl,
        country,
        consentCookie,
        secGpc,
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
