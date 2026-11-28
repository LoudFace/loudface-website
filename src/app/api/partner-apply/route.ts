import { NextRequest, NextResponse } from 'next/server';
import {
  buildPartnerNotionProperties,
  validatePartnerApplication,
  type PartnerApplicationPayload,
} from '@/lib/partner-apply';
import { CONTACT_EMAIL } from '@/lib/site-contact';

/**
 * POST /api/partner-apply
 *
 * Writes applications to the Notion DB "LoudFace Partner Applications"
 * (database_id hardcoded below — it's a stable identifier, not a secret).
 *
 * Env vars required:
 *   - NOTION_API_KEY (Bearer auth for the Notion integration)
 *
 * Fails loudly with HTTP 502 (plus a structured RECOVERY log line) if
 * NOTION_API_KEY is missing or Notion rejects the write — mirrors
 * /api/careers-apply so applicants are never told "received" when their
 * submission was not stored.
 *
 * If you add a property to the Notion DB, add it in src/lib/partner-apply.ts
 * AND in PartnerApplicationForm.tsx — otherwise that property stays blank.
 */

const NOTION_API_VERSION = '2022-06-28';
// Notion DB "LoudFace Partner Applications" — not a secret, fine to hardcode.
const NOTION_DB_ID = 'c597d4c9-817a-458a-b5b0-92dc4c9db147';
const NOTION_REQUEST_TIMEOUT_MS = 8000;
const ERROR_BODY_LOG_CHARS = 500;

class NotionRequestError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'NotionRequestError';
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
    const notionApiKey = process.env.NOTION_API_KEY ?? '';

    let stored = false;
    if (notionApiKey) {
      stored = await sendToNotionWithRetry(submission, notionApiKey);
    } else {
      console.error('[partner-apply] NOTION_API_KEY not set — cannot store application.');
    }

    if (!stored) {
      // Never return fake 200 when nothing was stored; log the full payload for recovery.
      console.error('[partner-apply] RECOVERY %s', JSON.stringify(submission));
      return NextResponse.json(
        {
          success: false,
          message: `We couldn't save your application just now. That's on us, not you. Your answers are still on this page — please try again or email ${CONTACT_EMAIL}.`,
        },
        { status: 502 },
      );
    }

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

/* ─── Notion ────────────────────────────────────────────────────── */

async function sendToNotionWithRetry(
  s: PartnerApplicationPayload,
  apiKey: string,
): Promise<boolean> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await sendToNotion(s, apiKey);
      return true;
    } catch (err) {
      const retryable = err instanceof NotionRequestError ? err.retryable : true;
      console.error('[partner-apply] Notion write failed (attempt %d):', attempt, err);
      if (!retryable || attempt === 2) return false;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return false;
}

async function sendToNotion(s: PartnerApplicationPayload, apiKey: string): Promise<void> {
  const res = await fetch('https://api.notion.com/v1/pages', {
    method: 'POST',
    signal: AbortSignal.timeout(NOTION_REQUEST_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Notion-Version': NOTION_API_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      parent: { database_id: NOTION_DB_ID },
      properties: buildPartnerNotionProperties(s),
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new NotionRequestError(
      `Notion API ${res.status}: ${errBody.slice(0, ERROR_BODY_LOG_CHARS)}`,
      res.status === 429 || res.status >= 500,
    );
  }
}
