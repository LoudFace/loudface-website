// Posts a lead card to Slack. Fire-and-forget: a Slack outage must never make
// the Cal.com webhook fail, because Cal.com retries a non-2xx and PostHog +
// Meta would then be double-counted. Every failure is logged and swallowed.

import { applyPath, type ApplyVertical, type RevenueBandId } from './apply-qualify';
import type { PartnerApplicationPayload } from './partner-apply';
import type { DocumentSurface } from './proposal-token';
import { isInternalEmail } from './site-contact';

type SlackBlock = Record<string, unknown>;

export type LeadNotification = {
  /** call_booked | call_rescheduled | call_cancelled */
  event: string;
  name?: string;
  email?: string;
  phone?: string;
  timeZone?: string;
  eventTitle?: string;
  startTime?: string;
  bookingUid?: string;
  /** Every booking question the attendee answered, label -> answer. */
  answers?: Record<string, string>;
  utm?: Record<string, string | undefined>;
};

// ---- One look for every message (Arnel, 24 Dec 2026) ----
// One framed card: a status picture, the news as the title, the facts, and a button. The spine's
// jobs/slack_notify.py draws the same card for every other LoudFace message and hosts the pictures.
export const SLACK_PICTURES = 'https://team.loudface.co/slack';

/** What people type into our forms and booking pages: it must never ping a channel or make a link. */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** `value` is Slack mark-up: escape anything a person typed. */
export function field(label: string, value: string): SlackBlock {
  return { type: 'mrkdwn', text: `*${escapeSlack(label)}*\n${value}`, verbatim: true };
}

const facts = (fields: SlackBlock[]): SlackBlock => ({ type: 'section', fields: fields.slice(0, 10) });
const note = (text: string): SlackBlock => ({ type: 'context', elements: [{ type: 'mrkdwn', text, verbatim: true }] });

export function mailLink(email: string | undefined): string {
  const safe = escapeSlack(email?.trim() ?? '');
  return safe ? `<mailto:${safe}|${safe}>` : 'Not given';
}

function siteLink(url: string): string {
  const typed = escapeSlack(url.trim().slice(0, 200));
  try {
    const { protocol, hostname, href } = new URL(url.trim());
    // Slack refuses a field over 2,000 characters.
    if ((protocol !== 'https:' && protocol !== 'http:') || href.length > 1500) return typed;
    return `<${escapeSlack(href).replace(/\|/g, '%7C')}|${hostname.replace(/^www\./, '')}>`;
  } catch {
    return typed;
  }
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return escapeSlack(code.toUpperCase());
  }
}

/** Where the lead came from, in words: "Came from meta_ads, paid-social. Campaign: law_q4". */
function cameFrom(utm: Record<string, string | undefined> | undefined): SlackBlock[] {
  const get = (key: string) => utm?.[key]?.trim();
  const from = [get('utm_source'), get('utm_medium')].filter(Boolean).join(', ');
  const rest = [
    ['Campaign', get('utm_campaign')],
    // Our own pages put their address here when no ad set it.
    [get('utm_content')?.startsWith('/') ? 'Page' : 'Content', get('utm_content')],
    ['Term', get('utm_term')],
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  const parts = [from && `Came from ${from}`, ...rest].filter(Boolean);
  return parts.length ? [note(escapeSlack(parts.join('. ')).slice(0, 1500))] : [];
}

type Tone = 'booked' | 'changed' | 'stopped' | 'info' | 'search' | 'good' | 'seen';

function card(title: string, subtitle: string, tone: Tone, body: SlackBlock[], button?: { label: string; url: string }): SlackBlock[] {
  const plain = (text: string) => ({ type: 'plain_text', text: text.length > 150 ? `${text.slice(0, 149)}…` : text, emoji: false });
  return [
    {
      type: 'container',
      title: plain(title),
      ...(subtitle ? { subtitle: plain(subtitle) } : {}),
      icon: { type: 'image', image_url: `${SLACK_PICTURES}/tone-${tone}.png`, alt_text: tone },
      child_blocks: [
        ...body,
        ...(button
          ? [{
              type: 'actions',
              elements: [{ type: 'button', action_id: 'open_link', style: 'primary', text: { type: 'plain_text', text: button.label }, url: button.url }],
            }]
          : []),
      ],
    },
  ];
}

// Cal.com sends the same event whoever moved or cancelled the call, so the title never says who did.
const BOOKING_NEWS: Record<string, { title: (who: string) => string; tone: Tone }> = {
  call_booked: { title: (who) => `${who} booked a call`, tone: 'booked' },
  call_rescheduled: { title: (who) => `Call with ${who} moved`, tone: 'changed' },
  call_cancelled: { title: (who) => `Call with ${who} cancelled`, tone: 'stopped' },
};

function bookingTitle(lead: LeadNotification): string {
  const who = lead.name?.trim() || lead.email?.trim() || 'someone';
  return (BOOKING_NEWS[lead.event]?.title ?? ((name: string) => `Booking with ${name} changed`))(who);
}

const bookingUrl = (uid: string): string => `https://app.cal.com/booking/${encodeURIComponent(uid)}`;

// Booking answers duplicated by their own field in the card.
// Ordered by preference: Cal.com's texted reminder field first, then plain phone fields.
const PHONE_ANSWER_KEYS = ['smsremindernumber', 'attendeephonenumber', 'phone', 'phonenumber'] as const;

// Cal.com's own fields and tracking tags, which say nothing about the person.
const SYSTEM_ANSWER = /^(utm.*|title|notes|guests|location|rescheduledreason)$/;

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function resolveLeadPhone(lead: LeadNotification): string | undefined {
  if (lead.phone?.trim()) return lead.phone.trim();
  const entries = Object.entries(lead.answers ?? {});
  for (const preferred of PHONE_ANSWER_KEYS) {
    for (const [label, value] of entries) {
      if (normalize(label) === preferred && value.trim()) return value.trim();
    }
  }
  return undefined;
}

export function formatWhen(startTime: string | undefined, timeZone: string | undefined): string {
  if (!startTime) return 'Not given';
  const parsed = Date.parse(startTime);
  if (!Number.isFinite(parsed)) return escapeSlack(startTime);
  // Slack renders <!date^…> in each reader's own timezone; the lead's own time sits underneath.
  const fallback = new Date(parsed).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const line = `<!date^${Math.floor(parsed / 1000)}^{date_short_pretty} at {time}|${fallback}>`;
  if (!timeZone) return line;
  try {
    const theirs = new Date(parsed).toLocaleString('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return `${line}\nFor them: ${theirs}, ${escapeSlack(timeZone.replace(/_/g, ' '))}`;
  } catch {
    return `${line}\nTheir timezone: ${escapeSlack(timeZone)}`;
  }
}

/** What they answered, minus the values in `shown`, which the card already has. A long answer in half the width is hard to
 *  read, so it gets a row of its own. */
export function answerBlocks(answers: Record<string, string> | undefined, shown: (string | undefined)[]): { short: SlackBlock[]; long: SlackBlock[] } {
  const short: SlackBlock[] = [];
  const long: SlackBlock[] = [];
  const seen = new Set(shown.map((value) => normalize(value ?? '')));
  for (const [label, value] of Object.entries(answers ?? {})) {
    const answer = value.trim().slice(0, 500);
    if (!answer || SYSTEM_ANSWER.test(normalize(label)) || seen.has(normalize(answer))) continue;
    const block = field(label.slice(0, 200), escapeSlack(answer));
    if (answer.length > 60 && long.length < 5) long.push({ type: 'section', expand: true, text: block });
    else short.push(block);
  }
  return { short: short.slice(0, 10), long };
}

export function buildLeadBlocks(lead: LeadNotification): SlackBlock[] {
  const phone = resolveLeadPhone(lead);
  const about = [
    field('When', formatWhen(lead.startTime, lead.timeZone)),
    field('Email', mailLink(lead.email)),
    ...(phone ? [field('Phone', escapeSlack(phone))] : []),
  ];
  const { short, long } = answerBlocks(lead.answers, [lead.name, lead.email, phone]);
  about.push(...short);
  return card(
    bookingTitle(lead),
    lead.eventTitle?.trim() ?? '',
    BOOKING_NEWS[lead.event]?.tone ?? 'info',
    [facts(about), ...(about.length > 10 ? [facts(about.slice(10))] : []), ...long, ...cameFrom(lead.utm)],
    lead.bookingUid ? { label: 'Open the booking', url: bookingUrl(lead.bookingUid) } : undefined,
  );
}

type SlackMessage = { text: string; blocks: SlackBlock[] };

/** Posts one card. A layout Slack will not draw must never cost us a lead, so its words are posted instead. */
async function postCard(url: string, headers: Record<string, string>, message: SlackMessage & Record<string, unknown>, logTag: string): Promise<boolean> {
  const send = async (body: Record<string, unknown>) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    const answer = await response.text();
    // A webhook answers "ok"; the API answers 200 with {"ok":false} when it refuses.
    if (response.ok && (answer === 'ok' || /"ok"\s*:\s*true/.test(answer))) return null;
    return `${response.status}: ${answer.slice(0, 500)}`;
  };

  try {
    let refusal = await send(message);
    if (refusal?.includes('invalid_blocks')) {
      console.error(`[${logTag}] Slack refused the card's layout, posting its words: ${refusal}`);
      refusal = await send({ ...message, blocks: undefined });
    }
    if (refusal) console.error(`[${logTag}] Slack returned ${refusal}`);
    return !refusal;
  } catch (error) {
    console.error(`[${logTag}] post failed`, error);
    return false;
  }
}

async function postSlackWebhook(message: SlackMessage, logTag: string): Promise<boolean> {
  const url = process.env.SLACK_LEADS_WEBHOOK_URL;
  if (!url) {
    console.warn(`[${logTag}] SLACK_LEADS_WEBHOOK_URL not configured, skipping`);
    return false;
  }
  return postCard(url, {}, message, logTag);
}

/** What the phone notification shows, and all that is posted if Slack refuses the card. */
function words(...parts: (string | undefined)[]): string {
  return escapeSlack(parts.map((part) => part?.trim()).filter(Boolean).join(', '));
}

export async function notifySlackOfLead(lead: LeadNotification): Promise<void> {
  const text = `${words(bookingTitle(lead), lead.email, resolveLeadPhone(lead))}. ${formatWhen(lead.startTime, lead.timeZone)}${lead.bookingUid ? ` <${bookingUrl(lead.bookingUid)}|Open the booking>` : ''}`;
  await postSlackWebhook({ text, blocks: buildLeadBlocks(lead) }, 'slack-notify');
}

export type AuditLeadNotification = {
  auditId: string;
  email: string;
  contactName?: string;
  companyName: string;
  url: string;
  country?: string;
};

const reportUrl = (lead: AuditLeadNotification): string => `https://www.loudface.co/audit/${lead.auditId}`;

export function buildAuditLeadBlocks(lead: AuditLeadNotification): SlackBlock[] {
  return card(
    `${lead.companyName.trim() || lead.email} ran an AI visibility audit`,
    lead.contactName?.trim() ?? '',
    'search',
    [
      facts([
        field('Email', mailLink(lead.email)),
        field('Website', siteLink(lead.url)),
        ...(lead.country ? [field('Country', countryName(lead.country))] : []),
      ]),
    ],
    { label: 'Open their report', url: reportUrl(lead) },
  );
}

/** Fire-and-forget Slack lead card for /ai-audit submissions. Never throws. */
export async function notifySlackOfAuditLead(lead: AuditLeadNotification): Promise<boolean> {
  const text = words(`${lead.companyName.trim() || lead.email} ran an AI visibility audit`, lead.contactName, lead.email, lead.url);
  return postSlackWebhook({ text: `${text}. <${reportUrl(lead)}|Open their report>`, blocks: buildAuditLeadBlocks(lead) }, 'slack-audit-lead');
}

const APPLY_REVENUE_LABELS: Record<RevenueBandId, string> = {
  under_50k: 'Under $50K/mo',
  '50k_100k': '$50K–$100K/mo',
  '100k_250k': '$100K–$250K/mo',
  '250k_500k': '$250K–$500K/mo',
  '500k_1m': '$500K–$1M/mo',
  '1m_plus': '$1M+/mo',
};

export type ApplyLeadNotification = {
  name: string;
  email: string;
  website: string;
  revenue: RevenueBandId;
  vertical: ApplyVertical;
  country?: string;
  utm?: Record<string, string | undefined>;
};

export function buildApplyLeadBlocks(lead: ApplyLeadNotification): SlackBlock[] {
  return card(
    `${lead.name.trim() || lead.email} applied and qualifies`,
    'No call booked yet. Follow up if no booking arrives.',
    'good',
    [
      facts([
        field('Email', mailLink(lead.email)),
        field('Website', siteLink(lead.website)),
        field('Monthly revenue', APPLY_REVENUE_LABELS[lead.revenue]),
        field('Page', `<https://www.loudface.co${applyPath(lead.vertical)}|${applyPath(lead.vertical)}>`),
        ...(lead.country ? [field('Country', countryName(lead.country))] : []),
      ]),
      ...cameFrom(lead.utm),
    ],
  );
}

/**
 * Fire-and-forget Slack lead card for qualified /apply submissions so prospects who drop off
 * before confirming a Cal.com slot can still be followed up. Skips internal @loudface.co emails.
 */
export async function notifySlackOfApplyLead(lead: ApplyLeadNotification): Promise<boolean> {
  if (isInternalEmail(lead.email)) return false;
  const text = words(`${lead.name.trim() || lead.email} applied and qualifies`, lead.email, APPLY_REVENUE_LABELS[lead.revenue], lead.website);
  return postSlackWebhook({ text, blocks: buildApplyLeadBlocks(lead) }, 'slack-apply-lead');
}

export function buildPartnerApplicationBlocks(application: PartnerApplicationPayload): SlackBlock[] {
  return card(
    `${application.fullName} applied to the partner program`,
    'The page promises a reply within 48 hours.',
    'info',
    [
      facts([
        field('Email', mailLink(application.email)),
        field('LinkedIn', siteLink(application.linkedin)),
        ...(application.website ? [field('Website', siteLink(application.website))] : []),
        field('Clients they serve', application.industry.join(', ')),
        field('Average client contract', application.acv),
        field('Would promote us', application.socialPromo ?? 'Not answered'),
        field('Would speak at a webinar', application.webinar ?? 'Not answered'),
      ]),
    ],
  );
}

/** Card for a partner application already saved in the CRM. Skips our own tests. Never throws. */
export async function notifySlackOfPartnerApplication(application: PartnerApplicationPayload): Promise<boolean> {
  if (isInternalEmail(application.email)) return false;
  const text = words(`${application.fullName} applied to the partner program`, application.email, application.linkedin);
  return postSlackWebhook({ text, blocks: buildPartnerApplicationBlocks(application) }, 'slack-partner-application');
}

export type DocumentUnlockNotification = {
  surface: DocumentSurface;
  token: string;
  clientName?: string;
  readerName?: string;
  readerEmail?: string;
  country?: string;
};

const SURFACE_META: Record<DocumentSurface, { label: string; pathPrefix: string }> = {
  proposal: { label: 'proposal', pathPrefix: 'p' },
  audit: { label: 'audit', pathPrefix: 'a' },
};

/**
 * Slack card for a private /p/<token> or /a/<token> unlock.
 * Never includes pricing, discounts, or access codes.
 */
export function buildDocumentUnlockBlocks(doc: DocumentUnlockNotification): SlackBlock[] {
  const { label } = SURFACE_META[doc.surface];
  const about = [
    ...(doc.readerName?.trim() ? [field('Prepared for', escapeSlack(doc.readerName.trim()))] : []),
    ...(doc.readerEmail ? [field('Email', mailLink(doc.readerEmail))] : []),
    ...(doc.country ? [field('Opened from', countryName(doc.country))] : []),
  ];
  return card(unlockTitle(doc), '', 'seen', about.length ? [facts(about)] : [], {
    label: `Open the ${label}`,
    url: documentUrl(doc),
  });
}

function documentUrl(doc: DocumentUnlockNotification): string {
  return `https://www.loudface.co/${SURFACE_META[doc.surface].pathPrefix}/${doc.token}`;
}

function unlockTitle(doc: DocumentUnlockNotification): string {
  return `${doc.clientName?.trim() || doc.readerName?.trim() || 'Someone'} opened their ${SURFACE_META[doc.surface].label}`;
}

/**
 * Consent-independent server-side unlock alert for /p/<token> and /a/<token>.
 * Routes to SLACK_PROPOSAL_ALERT_CHANNEL via SLACK_BOT_TOKEN when configured,
 * otherwise falls back to SLACK_LEADS_WEBHOOK_URL. Never throws.
 */
export async function notifySlackOfDocumentUnlock(doc: DocumentUnlockNotification): Promise<boolean> {
  const message = { text: `${words(unlockTitle(doc))}. <${documentUrl(doc)}|Open it>`, blocks: buildDocumentUnlockBlocks(doc) };
  const alertChannel = process.env.SLACK_PROPOSAL_ALERT_CHANNEL;
  if (!alertChannel) return postSlackWebhook(message, 'slack-document-unlock');

  const botToken = process.env.SLACK_BOT_TOKEN;
  if (!botToken) {
    console.error('[slack-document-unlock] SLACK_PROPOSAL_ALERT_CHANNEL is set without SLACK_BOT_TOKEN; alert not sent');
    return false;
  }
  return postCard(
    'https://slack.com/api/chat.postMessage',
    { Authorization: `Bearer ${botToken}` },
    { channel: alertChannel, icon_url: `${SLACK_PICTURES}/from-leads.png`, ...message },
    'slack-document-unlock',
  );
}
