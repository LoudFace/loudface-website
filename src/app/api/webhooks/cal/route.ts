import { cleanLandingPath } from '@/lib/first-touch';
import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { sendMetaScheduleEvent } from '@/lib/meta-capi';
import { bookingPhone, isMetaAdBooking, postApprovalCard, prepareSchedule } from '@/lib/meta-approval';
import { extractCalWebhookUtm, type CalTracking } from '@/lib/cal-attribution';
import { getPostHogServer } from '@/lib/posthog-server';
import { isInternalEmail } from '@/lib/site-contact';
import { notifySlackOfLead } from '@/lib/slack-notify';
import { sendBookedCallEmail } from '@/lib/booked-call-email';

type CalAttendee = {
  email?: string;
  name?: string;
  timeZone?: string;
};

type CalWebhookPayload = {
  triggerEvent: string;
  createdAt?: string;
  payload?: {
    uid?: string;
    bookingId?: number;
    eventTypeId?: number;
    type?: string;
    title?: string;
    startTime?: string;
    endTime?: string;
    status?: string;
    attendees?: CalAttendee[];
    organizer?: { email?: string; name?: string };
    responses?: Record<string, { label?: string; value?: unknown }>;
    metadata?: Record<string, unknown>;
    tracking?: CalTracking;
  };
};

// Only the lead source and AI/search prompt questions go to PostHog.
const ATTRIBUTION_QUESTION_NORMALIZED = 'howdidyouhearaboutus';
// The field's internal name in Cal.com is plain "source" — confirmed against
// the live booking API (bookingFieldsResponses.source) on 2026-08-19.
const ATTRIBUTION_FIELD_NAMES = new Set(['source', ATTRIBUTION_QUESTION_NORMALIZED]);
const MAX_ANSWER_LENGTH = 200;

function normalizeQuestion(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// The visible label is authoritative: Cal.com keeps a field's internal name
// when its label is edited, so a repurposed question could keep a matching
// name while asking something else entirely. The name is trusted only when
// the payload carries no label at all.
function matchesAttributionQuestion(key: string, label: string | undefined): boolean {
  if (typeof label === 'string' && label.trim()) {
    return normalizeQuestion(label) === ATTRIBUTION_QUESTION_NORMALIZED;
  }
  return ATTRIBUTION_FIELD_NAMES.has(normalizeQuestion(key));
}

function extractLeadSource(payload: CalWebhookPayload['payload']): string | undefined {
  for (const [key, resp] of Object.entries(payload?.responses ?? {})) {
    if (!matchesAttributionQuestion(key, resp?.label)) continue;
    const value = resp?.value;
    const asString =
      typeof value === 'string'
        ? value
        : Array.isArray(value)
          ? value
              .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
              .join(', ')
          : '';
    const trimmed = asString.trim().slice(0, MAX_ANSWER_LENGTH);
    if (trimmed) return trimmed;
  }
  return undefined;
}

function extractAiPrompt(payload: CalWebhookPayload['payload']): string | undefined {
  for (const [key, response] of Object.entries(payload?.responses ?? {})) {
    const label = typeof response?.label === 'string' ? normalizeQuestion(response.label) : '';
    const matches = label
      ? label === 'ifyoufoundusviaaiorsearchwhatdidyouask' || label.includes('foundusviaaiorsearch')
      : key === 'ai_prompt';
    if (!matches) continue;
    const answer = nonEmptyString(response?.value)?.trim();
    if (!answer) continue;
    // Drop answers that look like email addresses or phone numbers (including Unicode dashes)
    // while preserving non-PII numeric ranges like "2025-2026 12-month SEO plan".
    const normalized = answer.replace(/[\u2010-\u2015\u2212]/g, '-');
    const looksLikePhone =
      /(?:^|[^\d])(?:\+|00)\d(?:[\s().-]*\d){7,14}(?:$|[^\d])/.test(normalized) ||
      /(?:^|[^\d])(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?:$|[^\d])/.test(normalized) ||
      /(?:^|[^\d])\d{10,15}(?:$|[^\d])/.test(normalized);
    if (!answer.includes('@') && !looksLikePhone) return answer.slice(0, MAX_ANSWER_LENGTH);
  }
}

function hasTooManyDigits(value: string): boolean {
  return value.replace(/\D/g, '').length >= 7;
}

function bookingAttribution(payload: CalWebhookPayload['payload']) {
  const metadata = payload?.metadata;
  const source = nonEmptyString(metadata?.first_touch_source)?.trim().slice(0, 64);
  const channel = nonEmptyString(metadata?.first_touch_channel)?.trim();
  const host = nonEmptyString(metadata?.first_touch_referrer)?.trim();
  const path = nonEmptyString(metadata?.first_touch_path)?.trim();
  const prompt = extractAiPrompt(payload);
  return {
    ...(prompt && { ai_prompt: prompt }),
    ...(source && /^[a-z0-9._-]+$/.test(source) && !hasTooManyDigits(source) && { first_touch_source: source }),
    ...(channel && /^(ai|search|social|referral|paid)$/.test(channel) && { first_touch_channel: channel }),
    ...(host && /^[a-z0-9.-]{1,100}$/.test(host) && !hasTooManyDigits(host) && { first_touch_referrer: host }),
    ...(path?.startsWith('/') && { first_touch_path: cleanLandingPath(path) }),
  };
}

// Slack is an internal channel, so unlike PostHog it gets every answer the
// attendee gave — that is the point of the lead card. Labels are preferred over
// Cal.com's auto-generated field names because a human reads this.
function collectAnswers(payload: CalWebhookPayload['payload']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, resp] of Object.entries(payload?.responses ?? {})) {
    const value = resp?.value;
    const asString =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : Array.isArray(value)
            ? value.filter((item) => typeof item === 'string' && item.trim()).join(', ')
            : '';
    const trimmed = asString.trim();
    if (!trimmed) continue;
    const label = typeof resp?.label === 'string' && resp.label.trim() ? resp.label.trim() : key;
    out[label] = trimmed;
  }
  return out;
}

// Only the public intro call is a lead. The other event types on the Cal.com
// account are internal chats, partner calls and existing-client sessions, and a
// lead channel that carries those stops being read.
//
// The id is 529903, read from the live bookings API on 2026-09-01 for booking
// nK6u7SKLdHR2nhRFvWfKtL. An earlier value of 1985081 was wrong, and because the
// old check returned early on the id alone, every real intro call was classed as
// "not a lead" — no Slack card and no email. Hence the OR below: either signal
// qualifying is what makes this safe. A wrong id can no longer silence a lead.
//
// The /apply page books its own copy of the intro call (2026-10-31): same host, length, Google Meet and availability,
// with name, email and phone as its questions and the visitor's website and monthly revenue as hidden prefilled
// ones. Id 7718812, created through the Cal.com API that day. Its bookings are leads like any intro call.
const LEAD_EVENT_TYPE_IDS = new Set([529903, 7718812]);
const LEAD_EVENT_TYPE_SLUGS = new Set(['loudface-intro-call', 'loudface-intro-call-apply']);

function isLeadBooking(payload: CalWebhookPayload['payload']): boolean {
  if (payload?.type && LEAD_EVENT_TYPE_SLUGS.has(payload.type)) return true;
  return typeof payload?.eventTypeId === 'number' && LEAD_EVENT_TYPE_IDS.has(payload.eventTypeId);
}

const EVENT_MAP: Record<string, string> = {
  BOOKING_CREATED: 'call_booked',
  BOOKING_RESCHEDULED: 'call_rescheduled',
  BOOKING_CANCELLED: 'call_cancelled',
};

function verifySignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const received = header.replace(/^sha256=/, '');
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

function toEventTime(timestamp: string | undefined): number {
  const parsed = timestamp ? Date.parse(timestamp) : Number.NaN;
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : Math.floor(Date.now() / 1000);
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export async function POST(request: Request) {
  const secret = process.env.CAL_WEBHOOK_SECRET;
  if (!secret) {
    console.error('[cal-webhook] CAL_WEBHOOK_SECRET not configured');
    return NextResponse.json({ error: 'not configured' }, { status: 500 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get('x-cal-signature-256');

  if (!verifySignature(rawBody, signature, secret)) {
    console.warn('[cal-webhook] invalid signature');
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }

  let body: CalWebhookPayload;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const event = EVENT_MAP[body.triggerEvent];
  if (!event) {
    return NextResponse.json({ received: true, ignored: body.triggerEvent });
  }

  const attendee = body.payload?.attendees?.[0];
  const email = attendee?.email?.toLowerCase().trim();

  // An intro call booked by someone at LoudFace is a team test of the booker (the referral-tag check of
  // 2026-10-28 made one), never a lead: no email, no Slack card, no PostHog event and no Meta conversion.
  if (isLeadBooking(body.payload) && isInternalEmail(email)) {
    return NextResponse.json({ received: true, ignored: 'team test' });
  }

  const utm = extractCalWebhookUtm(body.payload);
  const phone = bookingPhone(body.payload?.responses);

  // Runs before the no-email guard: a booking with no attendee email is still a
  // lead a human should see. Never throws — see notifySlackOfLead. PostHog and
  // Meta below still receive every event type; only Slack is filtered.
  if (isLeadBooking(body.payload)) {
    // Only a brand-new booking gets the email. A reschedule or cancellation
    // must not send "thanks for booking" again.
    if (event === 'call_booked' && email) {
      // /apply bookings carry the website instead of a company name.
      const companyAnswer = body.payload?.responses?.['company-name']?.value ?? body.payload?.responses?.website?.value;
      await sendBookedCallEmail({
        name: attendee?.name,
        email,
        startTime: body.payload?.startTime,
        timeZone: attendee?.timeZone,
        bookingUid: body.payload?.uid,
        company: typeof companyAnswer === 'string' ? companyAnswer : undefined,
        fromAd: isMetaAdBooking({
          eventTypeId: body.payload?.eventTypeId,
          eventTypeSlug: body.payload?.type,
          fbc: nonEmptyString(body.payload?.metadata?.fbc),
          utmSource: utm.utm_source,
          utmMedium: utm.utm_medium,
        }),
      });
    }

    await notifySlackOfLead({
      event,
      name: attendee?.name,
      email,
      phone,
      timeZone: attendee?.timeZone,
      eventTitle: body.payload?.title ?? body.payload?.type,
      startTime: body.payload?.startTime,
      bookingUid: body.payload?.uid,
      answers: collectAnswers(body.payload),
      utm,
    });
  }

  if (!email) {
    console.warn('[cal-webhook] no attendee email in payload');
    return NextResponse.json({ received: true, warning: 'no email' });
  }

  // Direct cal.com bookings do not carry embed metadata, so browser match IDs are optional.
  const fbp = nonEmptyString(body.payload?.metadata?.fbp);
  const fbc = nonEmptyString(body.payload?.metadata?.fbc);
  // /apply bookings also carry the booker's browser, IP and page (ApplyCard's CalBooker), which Meta wants on Schedule.
  const userAgent = nonEmptyString(body.payload?.metadata?.ua);
  const clientIp = nonEmptyString(body.payload?.metadata?.ip);
  const sourceUrl = nonEmptyString(body.payload?.metadata?.src);

  const sendMetaSchedule = async () => {
    const bookingUid = body.payload?.uid;
    if (event !== 'call_booked' || !bookingUid) {
      const skipReasons: string[] = [];
      if (event !== 'call_booked') {
        skipReasons.push(`mapped event is ${JSON.stringify(event)}, expected "call_booked"`);
      }
      if (!bookingUid) skipReasons.push('body.payload.uid is absent');

      console.warn(
        `[meta-capi] skipped: ${skipReasons.join('; ')}; mapped_event=${JSON.stringify(event)} ` +
          `payload_uid_present=${Boolean(bookingUid)} raw_trigger_event=${JSON.stringify(body.triggerEvent)} ` +
          `fbp_present=${Boolean(fbp)} fbc_present=${Boolean(fbc)}`
      );
      return;
    }

    // Approval mode (lib/meta-approval.ts): an intro call reaches Meta only after someone clicks ✅ on its Slack card.
    // Other event types never reach Meta in this mode, and neither does an intro call that did not come from a Meta ad.
    if (process.env.META_SCHEDULE_MODE === 'approval') {
      if (!isLeadBooking(body.payload)) return;
      if (!isMetaAdBooking({ eventTypeId: body.payload?.eventTypeId, eventTypeSlug: body.payload?.type, fbc, utmSource: utm.utm_source, utmMedium: utm.utm_medium })) {
        console.log('[meta-approval] no card: booking did not come from a Meta ad');
        return;
      }
      const card = {
        name: attendee?.name,
        email,
        phone,
        startTime: body.payload?.startTime,
        timeZone: attendee?.timeZone,
        bookingUid,
        answers: collectAnswers(body.payload),
      };
      await postApprovalCard(
        card,
        prepareSchedule({ bookingUid, bookedAt: toEventTime(body.createdAt), email, phone: card.phone, name: attendee?.name, fbp, fbc, userAgent, clientIp, sourceUrl })
      );
      return;
    }

    await sendMetaScheduleEvent({
      bookingUid,
      email,
      phone,
      name: attendee?.name,
      eventTime: toEventTime(body.createdAt),
      fbp,
      fbc,
      userAgent,
      clientIp,
      sourceUrl,
    });
  };

  const posthog = getPostHogServer();
  if (!posthog) {
    console.warn('[cal-webhook] PostHog not configured, skipping capture');
    await sendMetaSchedule();
    return NextResponse.json({ received: true });
  }

  const leadSource = extractLeadSource(body.payload);

  const attribution = event === 'call_booked' ? bookingAttribution(body.payload) : {};

  const properties = {
    ...attribution,
    booking_uid: body.payload?.uid,
    booking_id: body.payload?.bookingId,
    event_type_id: body.payload?.eventTypeId,
    event_type: body.payload?.type,
    title: body.payload?.title,
    start_time: body.payload?.startTime,
    end_time: body.payload?.endTime,
    status: body.payload?.status,
    attendee_name: attendee?.name,
    attendee_timezone: attendee?.timeZone,
    organizer_email: body.payload?.organizer?.email,
    lead_source: leadSource,
    // The tag of the link that first brought the booker (lib/referral-tag.ts).
    lf_tag: nonEmptyString(body.payload?.metadata?.lf_tag),
    ...utm,
  };

  // lead_source also lives on the person so person-level breakdowns work —
  // same shape the 2026-08-19 backfill wrote for historical bookings.
  // First-touch attribution uses $set_once so a later rebooking never overwrites
  // the original acquisition channel on the person profile.
  posthog.identify({
    distinctId: email,
    properties: {
      $set: {
        email,
        name: attendee?.name,
        ...(leadSource ? { lead_source: leadSource } : {}),
      },
      ...(Object.keys(attribution).length ? { $set_once: attribution } : {}),
    },
  });

  posthog.capture({
    distinctId: email,
    event,
    properties,
  });

  await posthog.shutdown();

  await sendMetaSchedule();

  return NextResponse.json({ received: true, event });
}
