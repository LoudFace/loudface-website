// Posts a lead card to Slack. Fire-and-forget: a Slack outage must never make
// the Cal.com webhook fail, because Cal.com retries a non-2xx and PostHog +
// Meta would then be double-counted. Every failure is logged and swallowed.

import { applyPath, type ApplyVertical, type RevenueBandId } from './apply-qualify';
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

const HEADLINE: Record<string, string> = {
  call_booked: ':tada: New call booked',
  call_rescheduled: ':arrows_counterclockwise: Call rescheduled',
  call_cancelled: ':x: Call cancelled',
};

// Booking answers duplicated by their own field in the card.
// Ordered by preference: Cal.com's texted reminder field first, then plain phone fields.
const PHONE_ANSWER_KEYS = ['smsremindernumber', 'attendeephonenumber', 'phone', 'phonenumber'] as const;
const PHONE_ANSWER_SET = new Set<string>(PHONE_ANSWER_KEYS);
const SKIP_ANSWERS = new Set(['name', 'email', 'title', 'notes', 'guests', 'location', 'rescheduledreason']);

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

function formatWhen(startTime: string | undefined, timeZone: string | undefined): string {
  if (!startTime) return '—';
  const parsed = Date.parse(startTime);
  if (!Number.isFinite(parsed)) return startTime;
  // Slack renders <!date^…> in each reader's own timezone.
  const unix = Math.floor(parsed / 1000);
  const fallback = new Date(parsed).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const line = `<!date^${unix}^{date_short_pretty} at {time}|${fallback}>`;
  return timeZone ? `${line}\n_their time: ${timeZone}_` : line;
}

function field(label: string, value: string): SlackBlock {
  return { type: 'mrkdwn', text: `*${label}*\n${value}` };
}

export function buildLeadBlocks(lead: LeadNotification): SlackBlock[] {
  const headline = HEADLINE[lead.event] ?? ':bell: Booking update';
  const blocks: SlackBlock[] = [
    { type: 'header', text: { type: 'plain_text', text: headline, emoji: true } },
  ];

  const phone = resolveLeadPhone(lead);
  const primary: SlackBlock[] = [
    field('Name', lead.name?.trim() || '—'),
    field('Email', lead.email ? `<mailto:${lead.email}|${lead.email}>` : '—'),
    ...(phone ? [field('Phone', phone)] : []),
    field('When', formatWhen(lead.startTime, lead.timeZone)),
    field('Call type', lead.eventTitle?.trim() || '—'),
  ];
  blocks.push({ type: 'section', fields: primary });

  const extras: SlackBlock[] = [];
  for (const [label, value] of Object.entries(lead.answers ?? {})) {
    const norm = normalize(label);
    if (SKIP_ANSWERS.has(norm) || PHONE_ANSWER_SET.has(norm)) continue;
    const trimmed = value.trim().slice(0, 500);
    if (!trimmed) continue;
    extras.push(field(label, trimmed));
    // Slack caps a section at 10 fields; two sections is plenty for a booking form.
    if (extras.length === 10) break;
  }
  if (extras.length) blocks.push({ type: 'section', fields: extras });

  const utmPairs = Object.entries(lead.utm ?? {}).filter(([, v]) => Boolean(v));
  if (utmPairs.length) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: utmPairs.map(([k, v]) => `${k}: \`${v}\``).join('  ·  ') }],
    });
  }

  if (lead.bookingUid) {
    blocks.push({
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Open booking', emoji: true },
          url: `https://app.cal.com/booking/${lead.bookingUid}`,
        },
      ],
    });
  }

  return blocks;
}

async function postSlackWebhook(
  body: Record<string, unknown>,
  logTag: string,
): Promise<boolean> {
  const url = process.env.SLACK_LEADS_WEBHOOK_URL;
  if (!url) {
    console.warn(`[${logTag}] SLACK_LEADS_WEBHOOK_URL not configured, skipping`);
    return false;
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.error(`[${logTag}] Slack returned ${response.status}: ${await response.text()}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`[${logTag}] post failed`, error);
    return false;
  }
}

export async function notifySlackOfLead(lead: LeadNotification): Promise<void> {
  const headline = HEADLINE[lead.event] ?? 'Booking update';
  const body = {
    // Shown in the notification preview and by clients that cannot render blocks.
    text: `${headline}: ${lead.name?.trim() || lead.email || 'unknown lead'}`,
    blocks: buildLeadBlocks(lead),
  };

  await postSlackWebhook(body, 'slack-notify');
}

export type AuditLeadNotification = {
  auditId: string;
  email: string;
  contactName?: string;
  companyName: string;
  url: string;
  country?: string;
};

export function buildAuditLeadBlocks(lead: AuditLeadNotification): SlackBlock[] {
  const fields: SlackBlock[] = [
    field('Name', lead.contactName?.trim() || '—'),
    field('Email', `<mailto:${lead.email}|${lead.email}>`),
    field('Company', lead.companyName.trim() || '—'),
    field('Website', lead.url.trim()),
    ...(lead.country ? [field('Country', lead.country.toUpperCase())] : []),
  ];

  return [
    { type: 'header', text: { type: 'plain_text', text: ':mag: New AI visibility audit', emoji: true } },
    { type: 'section', fields },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Open audit report', emoji: true },
          url: `https://www.loudface.co/audit/${lead.auditId}`,
        },
      ],
    },
  ];
}

/** Fire-and-forget Slack lead card for /ai-audit submissions. Never throws. */
export async function notifySlackOfAuditLead(lead: AuditLeadNotification): Promise<boolean> {
  const body = {
    text: `:mag: New AI visibility audit: ${lead.contactName?.trim() || lead.email} (${lead.companyName})`,
    blocks: buildAuditLeadBlocks(lead),
  };
  return postSlackWebhook(body, 'slack-audit-lead');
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
  const fields: SlackBlock[] = [
    field('Name', lead.name.trim() || '—'),
    field('Email', `<mailto:${lead.email}|${lead.email}>`),
    field('Website', lead.website.trim()),
    field('Monthly revenue', APPLY_REVENUE_LABELS[lead.revenue]),
    field('Page', applyPath(lead.vertical)),
    ...(lead.country ? [field('Country', lead.country.toUpperCase())] : []),
  ];

  const blocks: SlackBlock[] = [
    { type: 'header', text: { type: 'plain_text', text: ':memo: Qualified /apply lead', emoji: true } },
    { type: 'section', fields },
  ];

  const utmPairs = Object.entries(lead.utm ?? {}).filter(([, v]) => Boolean(v));
  const contextParts: string[] = [
    'Completed the qualification form — follow up if no Cal.com booking arrives.',
  ];
  if (utmPairs.length) {
    contextParts.push(utmPairs.map(([k, v]) => `${k}: \`${v}\``).join('  ·  '));
  }
  blocks.push({
    type: 'context',
    elements: contextParts.map((text) => ({ type: 'mrkdwn', text })),
  });

  return blocks;
}

/**
 * Fire-and-forget Slack lead card for qualified /apply submissions so prospects who drop off
 * before confirming a Cal.com slot can still be followed up. Skips internal @loudface.co emails.
 */
export async function notifySlackOfApplyLead(lead: ApplyLeadNotification): Promise<boolean> {
  if (isInternalEmail(lead.email)) return false;
  const body = {
    text: `:memo: Qualified /apply lead: ${lead.name.trim() || lead.email} (${APPLY_REVENUE_LABELS[lead.revenue]} · ${lead.website.trim()})`,
    blocks: buildApplyLeadBlocks(lead),
  };
  return postSlackWebhook(body, 'slack-apply-lead');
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
  proposal: { label: 'Proposal', pathPrefix: 'p' },
  audit: { label: 'Audit', pathPrefix: 'a' },
};

/**
 * Slack card for a private /p/<token> or /a/<token> unlock.
 * Never includes pricing, discounts, or access codes.
 */
export function buildDocumentUnlockBlocks(doc: DocumentUnlockNotification): SlackBlock[] {
  const { label, pathPrefix } = SURFACE_META[doc.surface];
  const fields: SlackBlock[] = [
    field('Client', doc.clientName?.trim() || '—'),
    field('Prepared for', doc.readerName?.trim() || '—'),
    ...(doc.readerEmail ? [field('Email', `<mailto:${doc.readerEmail}|${doc.readerEmail}>`)] : []),
    ...(doc.country ? [field('Country', doc.country.toUpperCase())] : []),
  ];

  return [
    { type: 'header', text: { type: 'plain_text', text: `:unlock: ${label} unlocked`, emoji: true } },
    { type: 'section', fields },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: `Open ${label.toLowerCase()}`, emoji: true },
          url: `https://www.loudface.co/${pathPrefix}/${doc.token}`,
        },
      ],
    },
  ];
}

/**
 * Consent-independent server-side unlock alert for /p/<token> and /a/<token>.
 * Routes to SLACK_PROPOSAL_ALERT_CHANNEL via SLACK_BOT_TOKEN when configured,
 * otherwise falls back to SLACK_LEADS_WEBHOOK_URL. Never throws.
 */
export async function notifySlackOfDocumentUnlock(doc: DocumentUnlockNotification): Promise<boolean> {
  const { label } = SURFACE_META[doc.surface];
  const who = doc.clientName?.trim() || doc.readerName?.trim() || doc.token;
  const text = `:unlock: ${label} unlocked: ${who}`;
  const blocks = buildDocumentUnlockBlocks(doc);

  const botToken = process.env.SLACK_BOT_TOKEN;
  const alertChannel = process.env.SLACK_PROPOSAL_ALERT_CHANNEL;
  if (alertChannel) {
    if (!botToken) {
      console.error('[slack-document-unlock] SLACK_PROPOSAL_ALERT_CHANNEL is set without SLACK_BOT_TOKEN; alert not sent');
      return false;
    }
    try {
      const response = await fetch('https://slack.com/api/chat.postMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${botToken}` },
        body: JSON.stringify({ channel: alertChannel, text, blocks }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        console.error(`[slack-document-unlock] Slack API returned ${response.status}: ${await response.text()}`);
        return false;
      }
      const parsed: unknown = await response.json();
      const ok = typeof parsed === 'object' && parsed !== null && 'ok' in parsed && parsed.ok === true;
      if (!ok) {
        const errCode = typeof parsed === 'object' && parsed !== null && 'error' in parsed ? String(parsed.error) : 'unknown';
        console.error(`[slack-document-unlock] Slack API refused alert: ${errCode}`);
        return false;
      }
      return true;
    } catch (error) {
      console.error('[slack-document-unlock] Slack API post failed', error);
      return false;
    }
  }

  return postSlackWebhook({ text, blocks }, 'slack-document-unlock');
}
