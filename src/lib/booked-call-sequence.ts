// When each pre-call email goes out, and the send itself.
// The emails are in booked-call-sequence-emails.ts; email 1 stays in booked-call-email.ts.
//
// How it runs: the cron at /api/cron/booked-call-sequence wakes every 15 minutes, reads the
// upcoming intro-call bookings from Cal.com (CAL_API_KEY), works out each one's plan and sends
// what is due. Cal.com is the booking record: a cancelled call is no longer upcoming, and a moved
// call comes back as a new booking marked as rescheduled. Sent keys are stored in Redis when
// REDIS_URL is configured (so a 6–20h window does not re-POST to Resend every 15 minutes), with
// Resend's 24-hour Idempotency-Key (`booked-call-<n>-<uid>`) as defense-in-depth. Every email's
// copy is derived from `step.sendAt` (never the cron tick `now`), so retries never drift across
// midnight under the same Idempotency-Key.
//
// BOOKED_CALL_SEQUENCE defaults to live sending unless explicitly paused ("off" or "dry_run").
// BOOKED_CALL_SEQUENCE_SINCE (ISO time of the switch-on) starts the plan of a call booked before
// then at the switch-on, so nothing counts as overdue.

import { createHash } from 'node:crypto';
import { buildParts, companyName } from './booked-call-email';
import { SEQUENCE_EMAILS, type SequenceEmailNumber, type SequenceLead, type Vertical } from './booked-call-sequence-emails';
import { getRedis } from './audit/pipeline';
import { isInternalEmail } from './site-contact';

export type LeadBooking = {
  uid: string;
  email: string;
  name?: string;
  startTime: string;
  timeZone?: string;
  bookedAt: string;
  /** The company-name answer (intro call) or the website answer (/apply). */
  company?: string;
  /** The page the booking was made on (/apply bookings only). */
  src?: string;
  joinUrl?: string;
  /** Prior Cal.com booking UID when rescheduled; used alongside lead-email dedupe so unsent nurture steps still send. */
  rescheduledFromUid?: string;
};

export type PlannedEmail = { n: SequenceEmailNumber; sendAt: Date; until: Date };

const HOUR = 3_600_000;
const NURTURE_HOUR = 9; // 09:00 in the lead's own zone, weekdays only
// A call booked close in (or over a weekend) spreads its nurture emails at least two hours apart,
// between 08:00 and 19:00 on the lead's clock, never within two hours of the booking or the next
// fixed reminder. Nurture retry windows close by 20:00 local the same day so they never send at
// night or cross midnight.
const NURTURE_GAP = 2 * HOUR;
const MORNINGS_FROM_BOOKING = 10 * HOUR;
const MORNINGS_UNTIL_CALL = 36 * HOUR;
const DAY_BEFORE_MIN_LEAD = 30 * HOUR;
const NURTURE_WINDOW = 6 * HOUR;
const WAKING_FROM = 8;
const WAKING_UNTIL = 19;
const WAKING_WINDOW_END = 20;
const MAX_PLAN_DAYS = 31;
const NURTURE_EMAILS = [2, 3, 4] as const;
const NURTURE_EMAIL_SET = new Set<SequenceEmailNumber>(NURTURE_EMAILS);
const SENT_KEY_PREFIX = 'booked-call-seq:sent:';
const SENT_KEY_TTL_SECONDS = 7 * 24 * 60 * 60;
const NURTURE_SENT_KEY_TTL_SECONDS = 30 * 24 * 60 * 60;
const LIVE_SEQUENCE_MODES = new Set(['live', 'true', '1']);
const PAUSED_SEQUENCE_MODES = new Set(['off', 'dry_run', 'dry-run', 'false', '0']);

/**
 * Sending is enabled by default unless BOOKED_CALL_SEQUENCE explicitly pauses it ('off' or 'dry_run').
 * Throws loudly on unrecognized values so a misconfigured pause flag never silently sends live mail.
 */
export function isSequenceLive(envValue = process.env.BOOKED_CALL_SEQUENCE): boolean {
  const normalized = envValue?.trim().toLowerCase();
  if (!normalized || LIVE_SEQUENCE_MODES.has(normalized)) return true;
  if (PAUSED_SEQUENCE_MODES.has(normalized)) return false;
  throw new Error(`Unrecognized BOOKED_CALL_SEQUENCE value: ${JSON.stringify(envValue)}`);
}

// ---------- time in the lead's zone ----------

function zoneParts(at: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    weekday: 'short', hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { y: +get('year'), m: +get('month'), d: +get('day'), h: +get('hour'), min: +get('minute'), weekday: get('weekday') };
}

/** The instant that reads y-m-d hh:00 on a clock in `zone`. */
function atZoneTime(y: number, m: number, d: number, hour: number, zone: string): Date {
  let guess = Date.UTC(y, m - 1, d, hour);
  for (let i = 0; i < 2; i++) {
    const p = zoneParts(new Date(guess), zone);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    guess += Date.UTC(y, m - 1, d, hour) - shown;
  }
  return new Date(guess);
}

/** Weekday 09:00 slots in the lead's zone, from `from` to `to`. */
function morningSlots(from: Date, to: Date, zone: string): Date[] {
  const slots: Date[] = [];
  const start = zoneParts(from, zone);
  for (let day = 0; day < MAX_PLAN_DAYS; day++) {
    const noon = new Date(Date.UTC(start.y, start.m - 1, start.d + day, 12));
    const slot = atZoneTime(noon.getUTCFullYear(), noon.getUTCMonth() + 1, noon.getUTCDate(), NURTURE_HOUR, zone);
    if (slot > to) break;
    const weekday = zoneParts(slot, zone).weekday;
    if (slot >= from && weekday !== 'Sat' && weekday !== 'Sun') slots.push(slot);
  }
  return slots;
}

/** The stretches of `from`..`to` that fall between 08:00 and 19:00 on the lead's clock, any day. */
function wakingStretches(from: Date, to: Date, zone: string): Array<[Date, Date]> {
  const stretches: Array<[Date, Date]> = [];
  const start = zoneParts(from, zone);
  for (let day = 0; day < MAX_PLAN_DAYS; day++) {
    const noon = new Date(Date.UTC(start.y, start.m - 1, start.d + day, 12));
    const [y, m, d] = [noon.getUTCFullYear(), noon.getUTCMonth() + 1, noon.getUTCDate()];
    const open = atZoneTime(y, m, d, WAKING_FROM, zone);
    if (open > to) break;
    const a = new Date(Math.max(open.getTime(), from.getTime()));
    const b = new Date(Math.min(atZoneTime(y, m, d, WAKING_UNTIL, zone).getTime(), to.getTime()));
    if (a <= b) stretches.push([a, b]);
  }
  return stretches;
}

/**
 * Up to `NURTURE_EMAILS.length` moments spread evenly over the waking part of `from`..`to`,
 * first at the start and last at the end, never closer than NURTURE_GAP in waking time.
 */
function spreadSlots(from: Date, to: Date, zone: string): Date[] {
  const stretches = wakingStretches(from, to, zone);
  if (!stretches.length) return [];
  const total = stretches.reduce((sum, [a, b]) => sum + (b.getTime() - a.getTime()), 0);
  const count = Math.min(NURTURE_EMAILS.length, Math.floor(total / NURTURE_GAP) + 1);
  const at = (offset: number): Date => {
    for (const [a, b] of stretches) {
      const length = b.getTime() - a.getTime();
      if (offset <= length) return new Date(a.getTime() + offset);
      offset -= length;
    }
    throw new Error(`spreadSlots: offset ${offset}ms past the waking time`);
  };
  return Array.from({ length: count }, (_, i) => at(count === 1 ? 0 : (total * i) / (count - 1)));
}

const zoneOf = (b: LeadBooking): string => b.timeZone || 'UTC';

function callIsAt(startTime: string, sendAt: Date, zone: string): SequenceLead['callIs'] {
  const s = zoneParts(new Date(startTime), zone);
  const r = zoneParts(sendAt, zone);
  const diffDays = Math.round((Date.UTC(s.y, s.m - 1, s.d) - Date.UTC(r.y, r.m - 1, r.d)) / (24 * HOUR));
  if (diffDays <= 0) return 'today';
  if (diffDays === 1) return 'tomorrow';
  return 'later';
}

// ---------- the plan ----------

/**
 * Which emails a booking gets and when. `armedAt` is when the sequence started for it: the booking
 * time, or the switch-on time for a call booked before the sequence existed.
 *
 * Fixed moments:
 * - 5 (tomorrow): 24 hours before, when the call was booked at least 30 hours ahead.
 * - 6 (one hour): 60 minutes before, always.
 * Free moments, for 2, 3 and 4 in that order (rescheduled calls still plan them, and runSequence
 * skips only the nurture steps that were actually sent for the lead or prior booking):
 * - Three or more weekday 09:00 slots between 10 hours after booking and 36 hours before the call:
 *   2 on the first, 4 on the last, 3 in the middle.
 * - Fewer: spread evenly between 08:00 and 19:00 on any day, from two hours after booking to two
 *   hours before the next fixed reminder, at least two hours apart. What does not fit drops from
 *   the end: 4 first, then 3.
 * - Every nurture email's retry window closes at min(sendAt + 6h, 20:00 local same day, next - 1m).
 */
export function planFor(b: LeadBooking, armedAt: Date): PlannedEmail[] {
  const start = new Date(b.startTime);
  const zone = zoneOf(b);
  const fixed: PlannedEmail[] = [];

  if (start.getTime() - new Date(b.bookedAt).getTime() >= DAY_BEFORE_MIN_LEAD) {
    const at = new Date(start.getTime() - 24 * HOUR);
    fixed.push({ n: 5, sendAt: at, until: new Date(start.getTime() - 4 * HOUR) });
  }
  fixed.push({ n: 6, sendAt: new Date(start.getTime() - HOUR), until: new Date(start.getTime() - 10 * 60_000) });

  const plan: PlannedEmail[] = [];
  const mornings = morningSlots(
    new Date(armedAt.getTime() + MORNINGS_FROM_BOOKING),
    new Date(start.getTime() - MORNINGS_UNTIL_CALL),
    zone,
  );
  const chosen = mornings.length >= NURTURE_EMAILS.length
    ? [mornings[0], mornings[Math.round((mornings.length - 1) / 2)], mornings[mornings.length - 1]]
    : spreadSlots(
        new Date(armedAt.getTime() + NURTURE_GAP),
        new Date(fixed[0].sendAt.getTime() - NURTURE_GAP),
        zone,
      );
  for (let i = 0; i < chosen.length; i++) {
    const sendAt = chosen[i];
    const next = chosen[i + 1] ?? fixed[0].sendAt;
    const p = zoneParts(sendAt, zone);
    const wakingEnd = atZoneTime(p.y, p.m, p.d, WAKING_WINDOW_END, zone);
    const until = new Date(Math.min(sendAt.getTime() + NURTURE_WINDOW, wakingEnd.getTime(), next.getTime() - 60_000));
    plan.push({ n: NURTURE_EMAILS[i], sendAt, until });
  }

  return [...plan, ...fixed];
}

export function verticalOf(src?: string): Vertical {
  const path = (src ?? '').replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0];
  if (path.startsWith('/apply/legal')) return 'legal';
  if (path.startsWith('/apply/saas')) return 'saas';
  if (path.startsWith('/apply')) return 'info';
  return 'site';
}

/** A typed company name as written; a typed web address as its bare host; else "your business". */
function siteLabel(b: LeadBooking): string {
  const typed = (b.company ?? '').trim();
  const host = typed.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0];
  if (/^[\w-]+(\.[\w-]+)+$/.test(host)) return host.toLowerCase();
  const name = companyName(typed, b.email);
  return name === 'your business' ? 'your business' : name;
}

/**
 * Build the template inputs for one booking. Pass `sendAt` (the planned `step.sendAt`, never tick
 * `now`) so relative phrasing ("today", "tomorrow", "on Friday") is deterministic per Idempotency-Key.
 */
export function leadFor(b: LeadBooking, sendAt: Date = new Date(b.bookedAt)): SequenceLead | null {
  const parts = buildParts(b.email, b.name, b.startTime, b.timeZone, b.company);
  if (!parts) return null;
  return {
    firstName: parts.first_name,
    site: siteLabel(b),
    callDate: parts.call_date,
    callTime: parts.call_time,
    callDay: parts.call_day,
    callIs: callIsAt(b.startTime, sendAt, zoneOf(b)),
    callMonth: parts.call_month,
    callDaynum: parts.call_daynum,
    tzLabel: parts.tz_label,
    joinUrl: b.joinUrl || `https://app.cal.com/booking/${b.uid}`,
    rescheduleUrl: `https://app.cal.com/reschedule/${b.uid}`,
    vertical: verticalOf(b.src),
  };
}

// ---------- the bookings, from Cal.com ----------

// Same two event types the webhook treats as leads (api/webhooks/cal/route.ts).
const LEAD_EVENT_TYPE_IDS = new Set([529903, 7718812]);
const LEAD_EVENT_TYPE_SLUGS = new Set(['loudface-intro-call', 'loudface-intro-call-apply']);

type CalBooking = {
  uid: string;
  status?: string;
  start: string;
  createdAt: string;
  eventTypeId?: number;
  eventType?: { slug?: string };
  attendees?: Array<{ name?: string; email?: string; timeZone?: string }>;
  bookingFieldsResponses?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  meetingUrl?: string;
  location?: string;
  rescheduledFromUid?: string | null;
  fromReschedule?: string | null;
};

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export function toLeadBooking(c: CalBooking): LeadBooking | null {
  const isLead = LEAD_EVENT_TYPE_SLUGS.has(c.eventType?.slug ?? '') || LEAD_EVENT_TYPE_IDS.has(c.eventTypeId ?? -1);
  const guest = c.attendees?.[0];
  const email = guest?.email?.toLowerCase().trim();
  if (!isLead || c.status !== 'accepted' || !email) return null;
  // LoudFace team tests and bookings marked "(ignore)" are never leads.
  if (isInternalEmail(email) || /\(ignore\)/i.test(guest?.name ?? '')) return null;
  const f = c.bookingFieldsResponses ?? {};
  const rescheduledFromUid = str(c.rescheduledFromUid) ?? str(c.fromReschedule);
  return {
    uid: c.uid,
    email,
    name: guest?.name,
    startTime: c.start,
    timeZone: guest?.timeZone,
    bookedAt: c.createdAt,
    company: str(f['company-name']) ?? str(f.website),
    src: str(c.metadata?.src),
    joinUrl: [c.meetingUrl, c.location].find((v): v is string => typeof v === 'string' && v.startsWith('https://')),
    ...(rescheduledFromUid ? { rescheduledFromUid } : {}),
  };
}

async function upcomingBookings(): Promise<LeadBooking[]> {
  const key = process.env.CAL_API_KEY;
  if (!key) throw new Error('CAL_API_KEY is not set');
  const res = await fetch('https://api.cal.com/v2/bookings?status=upcoming&take=100&sortStart=asc', {
    headers: { Authorization: `Bearer ${key}`, 'cal-api-version': '2024-08-13' },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Cal.com returned ${res.status}`);
  const body = (await res.json()) as { data?: CalBooking[] };
  return (body.data ?? []).map(toLeadBooking).filter((b): b is LeadBooking => b !== null);
}

// ---------- the send ----------

const FROM = 'Arnel Bukva <arnel@mail.loudface.co>';
const REPLY_TO = 'arnel@loudface.co';

export function idempotencyKeyFor(uid: string, n: SequenceEmailNumber): string {
  return `booked-call-${n}-${uid}`;
}

/** Lead-scoped dedupe key for nurture steps (2, 3, 4) so reschedules skip only steps actually sent. */
export function nurtureSentKeyFor(email: string, n: SequenceEmailNumber): string {
  const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 24);
  return `booked-call-nurture-${n}-${hash}`;
}

export interface SequenceSentStore {
  has(key: string): Promise<boolean>;
  mark(key: string, ttlSeconds?: number): Promise<void>;
}

/**
 * Redis-backed sent-key cache so 15-minute cron ticks inside a 6–20h send window do not re-POST
 * to Resend on every tick. Fails open to Resend's own Idempotency-Key when Redis is unavailable.
 */
function createRedisSentStore(): SequenceSentStore {
  let warnedMissingRedis = false;
  const checkConfigured = (): boolean => {
    if (process.env.REDIS_URL) return true;
    if (!warnedMissingRedis) {
      warnedMissingRedis = true;
      console.warn('[booked-call-sequence] REDIS_URL is not set; falling back to Resend Idempotency-Key deduplication');
    }
    return false;
  };
  return {
    async has(key: string): Promise<boolean> {
      if (!checkConfigured()) return false;
      try {
        const redis = await getRedis();
        return (await redis.get(`${SENT_KEY_PREFIX}${key}`)) !== null;
      } catch (error) {
        console.warn(`[booked-call-sequence] Redis read failed for ${key}, falling back to Resend idempotency:`, error);
        return false;
      }
    },
    async mark(key: string, ttlSeconds = SENT_KEY_TTL_SECONDS): Promise<void> {
      if (!checkConfigured()) return;
      try {
        const redis = await getRedis();
        await redis.set(`${SENT_KEY_PREFIX}${key}`, '1', { EX: ttlSeconds });
      } catch (error) {
        console.warn(`[booked-call-sequence] Redis write failed for ${key}:`, error);
      }
    },
  };
}

async function send(b: LeadBooking, n: SequenceEmailNumber, lead: SequenceLead): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error(`[booked-call-sequence] RESEND_API_KEY is not set; refusing to send email ${n} for ${b.uid}`);
    return false;
  }
  const email = SEQUENCE_EMAILS[n](lead);
  if (email.html.includes('{{')) {
    console.error(`[booked-call-sequence] unfilled placeholder in email ${n}, refusing to send`);
    return false;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKeyFor(b.uid, n) },
    body: JSON.stringify({ from: FROM, to: [b.email], reply_to: REPLY_TO, subject: email.subject, html: email.html, text: email.text }),
  });
  if (!res.ok) {
    console.error(`[booked-call-sequence] Resend returned ${res.status} for email ${n} to ${b.uid}: ${await res.text()}`);
    return false;
  }
  const sent = (await res.json()) as { id?: string };
  console.log(`[booked-call-sequence] sent email ${n} (${sent.id}) to ${b.email} for ${b.uid}`);
  return true;
}

export type RunReport = { live: boolean; bookings: number; sent: string[]; due: string[]; failed: string[]; alreadySent: string[] };

export type RunSequenceDeps = {
  live?: boolean;
  since?: Date | null;
  fetchBookings?: () => Promise<LeadBooking[]>;
  sendEmail?: (b: LeadBooking, n: SequenceEmailNumber, lead: SequenceLead) => Promise<boolean>;
  sentStore?: SequenceSentStore;
};

/** One cron tick. Sends each email whose moment has come and whose window has not closed. */
export async function runSequence(now = new Date(), deps: RunSequenceDeps = {}): Promise<RunReport> {
  const live = deps.live ?? isSequenceLive();
  const report: RunReport = { live, bookings: 0, sent: [], due: [], failed: [], alreadySent: [] };
  const since = deps.since !== undefined
    ? deps.since
    : (process.env.BOOKED_CALL_SEQUENCE_SINCE ? new Date(process.env.BOOKED_CALL_SEQUENCE_SINCE) : null);
  const fetchBookings = deps.fetchBookings ?? upcomingBookings;
  const sendEmail = deps.sendEmail ?? send;
  const sentStore = deps.sentStore ?? createRedisSentStore();

  for (const b of await fetchBookings()) {
    report.bookings++;
    const bookedAt = new Date(b.bookedAt);
    const armedAt = since && since > bookedAt ? since : bookedAt;
    for (const step of planFor(b, armedAt)) {
      if (now < step.sendAt || now > step.until) continue;
      // Anchor callIs to step.sendAt (not tick `now`) so retries across midnight produce identical payloads.
      const lead = leadFor(b, step.sendAt);
      if (!lead) continue;
      const tag = `${b.uid}#${step.n}`;
      const key = idempotencyKeyFor(b.uid, step.n);
      const isNurture = NURTURE_EMAIL_SET.has(step.n);
      const nurtureKey = isNurture ? nurtureSentKeyFor(b.email, step.n) : null;
      const priorBookingKey = isNurture && b.rescheduledFromUid ? idempotencyKeyFor(b.rescheduledFromUid, step.n) : null;
      if (live) {
        const dedupeKeys = [key, ...(nurtureKey ? [nurtureKey] : []), ...(priorBookingKey ? [priorBookingKey] : [])];
        let sentBefore = false;
        for (const dedupeKey of dedupeKeys) {
          if (await sentStore.has(dedupeKey)) {
            sentBefore = true;
            break;
          }
        }
        if (sentBefore) {
          report.alreadySent.push(tag);
          continue;
        }
      }
      report.due.push(tag);
      if (!live) continue;
      const ok = await sendEmail(b, step.n, lead).catch((error) => {
        console.error(`[booked-call-sequence] send failed for ${tag}`, error);
        return false;
      });
      if (ok) {
        await sentStore.mark(key);
        if (nurtureKey) await sentStore.mark(nurtureKey, NURTURE_SENT_KEY_TTL_SECONDS);
        report.sent.push(tag);
      } else {
        report.failed.push(tag);
      }
    }
  }
  console.log(`[booked-call-sequence] ${live ? 'live' : 'paused'}: ${report.bookings} upcoming, due ${report.due.join(', ') || 'none'}`);
  if (report.failed.length > 0) {
    console.error(`[booked-call-sequence] failed sends: ${report.failed.join(', ')}`);
  }
  return report;
}
