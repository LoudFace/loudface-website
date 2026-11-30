/**
 * Server-side lead delivery for /ai-audit submissions.
 *
 * Ensures prospect contact details (email, name, website, report URL) are delivered
 * to Slack immediately on submission rather than expiring silently in 30-day Redis/RAM,
 * and records the first-party server-side conversion in PostHog unconditionally
 * (matching api/webhooks/cal/route.ts) so EEA/UK/VPN and ad-blocker leads stay counted.
 */

import { isInternalEmail } from '../site-contact';
import { notifySlackOfAuditLead, type AuditLeadNotification } from '../slack-notify';

export interface ServerPostHogLike {
  identify(args: { distinctId: string; properties?: Record<string, unknown> }): void;
  capture(args: { distinctId: string; event: string; properties?: Record<string, unknown> }): void;
  shutdown(): Promise<void>;
}

export interface AuditLeadDeliveryDeps {
  notifySlack?: (lead: AuditLeadNotification) => Promise<boolean>;
  getPostHog?: () => Promise<ServerPostHogLike | null>;
}

export type AuditLeadDeliveryResult =
  | { skippedInternal: true }
  | { skippedInternal: false; slackSent: boolean; posthogCaptured: boolean };

async function defaultGetPostHog(): Promise<ServerPostHogLike | null> {
  const { getPostHogServer } = await import('../posthog-server');
  return getPostHogServer();
}

export async function deliverAuditLead(
  input: AuditLeadNotification,
  deps: AuditLeadDeliveryDeps = {},
): Promise<AuditLeadDeliveryResult> {
  const email = input.email.trim().toLowerCase();
  if (isInternalEmail(email)) {
    return { skippedInternal: true };
  }

  const notifySlack = deps.notifySlack ?? notifySlackOfAuditLead;
  const getPostHog = deps.getPostHog ?? defaultGetPostHog;

  const slackSent = await notifySlack({
    auditId: input.auditId,
    email,
    contactName: input.contactName,
    companyName: input.companyName,
    url: input.url,
    country: input.country,
  });

  let posthogCaptured = false;
  try {
    const posthog = await getPostHog();
    if (posthog) {
      const emailDomain = email.split('@')[1] ?? '';
      posthog.identify({
        distinctId: email,
        properties: {
          email,
          ...(input.contactName ? { name: input.contactName } : {}),
          company: input.companyName,
        },
      });
      posthog.capture({
        distinctId: email,
        event: 'audit_lead_captured',
        properties: {
          audit_id: input.auditId,
          email_domain: emailDomain,
          company_name: input.companyName,
          url: input.url,
          ...(input.country ? { country: input.country } : {}),
          source: 'server',
        },
      });
      await posthog.shutdown();
      posthogCaptured = true;
    }
  } catch (err) {
    console.error('[audit-lead-delivery] PostHog capture failed:', err);
  }

  return { skippedInternal: false, slackSent, posthogCaptured };
}
