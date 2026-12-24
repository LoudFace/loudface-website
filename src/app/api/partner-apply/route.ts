import { NextRequest, NextResponse } from 'next/server';
import {
  buildPartnerRecord,
  validatePartnerApplication,
  type PartnerApplicationPayload,
} from '@/lib/partner-apply';
import { CONTACT_EMAIL } from '@/lib/site-contact';
import { notifySlackOfPartnerApplication } from '@/lib/slack-notify';

/**
 * POST /api/partner-apply
 *
 * Files applications as Partner applications in our CRM, the self-hosted Twenty
 * at crm.loudface.co (repo LoudFace/loudface-crm), then posts a card to
 * #new-leads. A Slack failure never fails the application.
 *
 * Env var required:
 *   - CRM_TWENTY_API_KEY: the CRM's "website-forms" key. Its role may read,
 *     create and update Partner applications and nothing else.
 *
 * Fails loudly with HTTP 500 (plus a structured RECOVERY log line) if the key
 * is missing or the CRM rejects the write, like /api/careers-apply, so
 * applicants are never told "received" when their submission was not stored.
 * Never 502 or 504: Cloudflare swaps those for its own page, and the applicant
 * sees "Network error" instead of our message (20 lost tries, 20 Dec 2026).
 *
 * A new form field needs a line in src/lib/partner-apply.ts and a field in
 * loudface-crm scripts/partner_application_schema.py, or it is dropped.
 */

// upsert: the record id comes from the email address, so a retry never files someone twice.
const CRM_APPLICATIONS_URL = 'https://crm.loudface.co/rest/partnerApplications?upsert=true';
const CRM_REQUEST_TIMEOUT_MS = 8000;
const ERROR_BODY_LOG_CHARS = 500;

class CrmRequestError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'CrmRequestError';
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validated = validatePartnerApplication(body);
    if (!validated.ok) {
      return NextResponse.json(
        { success: false, message: validated.message },
        { status: 400 },
      );
    }

    const { submission } = validated;
    const crmApiKey = process.env.CRM_TWENTY_API_KEY ?? '';

    let stored = false;
    if (crmApiKey) {
      stored = await fileApplicationWithRetry(submission, crmApiKey);
    } else {
      console.error('[partner-apply] CRM_TWENTY_API_KEY not set; cannot store application.');
    }

    if (!stored) {
      // Never return fake 200 when nothing was stored; log the full payload for recovery.
      console.error('[partner-apply] RECOVERY %s', JSON.stringify(submission));
      return NextResponse.json(
        {
          success: false,
          message: `We couldn't save your application just now. That's on us, not you. Your answers are still on this page — please try again or email ${CONTACT_EMAIL}.`,
        },
        { status: 500 },
      );
    }

    await notifySlackOfPartnerApplication(submission);

    return NextResponse.json(
      { success: true, message: 'Application received.' },
      { status: 200 },
    );
  } catch (error) {
    console.error('[partner-apply] Unexpected error:', error);
    return NextResponse.json(
      { success: false, message: 'An error occurred. Please try again.' },
      { status: 500 },
    );
  }
}

/* ─── CRM (Twenty) ──────────────────────────────────────────────── */

async function fileApplicationWithRetry(
  s: PartnerApplicationPayload,
  apiKey: string,
): Promise<boolean> {
  const record = buildPartnerRecord(s, new Date());
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await fileApplication(record, apiKey);
      return true;
    } catch (err) {
      const retryable = err instanceof CrmRequestError ? err.retryable : true;
      console.error('[partner-apply] CRM write failed (attempt %d):', attempt, err);
      if (!retryable || attempt === 2) return false;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return false;
}

async function fileApplication(record: Record<string, unknown>, apiKey: string): Promise<void> {
  const res = await fetch(CRM_APPLICATIONS_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(CRM_REQUEST_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(record),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new CrmRequestError(
      `CRM ${res.status}: ${errBody.slice(0, ERROR_BODY_LOG_CHARS)}`,
      res.status === 429 || res.status >= 500,
    );
  }

  // A sign-in page or an empty reply can also be a 200. Only the saved record proves it was stored.
  const saved = (await res.json()) as { data?: { createPartnerApplication?: { id?: string } } };
  if (saved.data?.createPartnerApplication?.id !== record.id) {
    throw new CrmRequestError('CRM answered without the saved application', false);
  }
}
