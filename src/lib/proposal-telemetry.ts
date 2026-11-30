/**
 * Cookieless first-party server telemetry for gated /p/<token> and /a/<token> documents.
 *
 * Kept free of `server-only` / Next.js route imports so every authorization,
 * internal-viewer suppression, and PostHog payload branch can be exercised directly
 * in unit tests (same pattern as src/lib/private-doc-unlock.ts).
 */

import type { ServerPostHogLike } from './audit/lead-delivery';
import type { PrivateDocGate, PrivateDocMetadata } from './private-doc-unlock';
import { isValidProposalToken, type DocumentSurface } from './proposal-token';

const MAX_EVENTS_PER_BATCH = 20;
const MAX_LABEL_LENGTH = 120;

export type ProposalTelemetryState = 'locked' | 'unlocked';

export type ProposalTelemetryEvent =
  | { kind: 'opened' }
  | { kind: 'unlocked' }
  | { kind: 'section_viewed'; section: string; sectionType?: string }
  | { kind: 'pricing_viewed'; section: string };

export interface ProposalTelemetryPayload {
  state: ProposalTelemetryState;
  events: ProposalTelemetryEvent[];
}

export interface ProcessProposalTelemetryConfig {
  surface: DocumentSurface;
  token: string;
  body: unknown;
  accessCookieValue: string | undefined;
  internalCookieValue: string | undefined;
  isLive: (gate: PrivateDocGate) => boolean;
  verifyCookie: (cookieValue: string | undefined, token: string, accessCode: string) => boolean;
  fetchGate: (token: string) => Promise<PrivateDocGate | null>;
  fetchMetadata: (token: string) => Promise<PrivateDocMetadata | null>;
  getPostHog: () => ServerPostHogLike | null;
}

export type ProcessProposalTelemetryResult =
  | { ok: true; status: 204; skippedInternal: true; captured: 0 }
  | { ok: true; status: 204; skippedInternal: false; captured: number }
  | { ok: false; status: 400 | 403 | 404 | 502; reason: string };

function cleanLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, MAX_LABEL_LENGTH);
  return trimmed || undefined;
}

export function parseProposalTelemetryBody(raw: unknown): ProposalTelemetryPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const state = record.state;
  if (state !== 'locked' && state !== 'unlocked') return null;
  if (!Array.isArray(record.events) || record.events.length === 0 || record.events.length > MAX_EVENTS_PER_BATCH) {
    return null;
  }

  const events: ProposalTelemetryEvent[] = [];
  for (const item of record.events) {
    if (!item || typeof item !== 'object') return null;
    const ev = item as Record<string, unknown>;
    switch (ev.kind) {
      case 'opened':
        events.push({ kind: 'opened' });
        break;
      case 'unlocked':
        events.push({ kind: 'unlocked' });
        break;
      case 'section_viewed': {
        const section = cleanLabel(ev.section);
        if (!section) return null;
        events.push({
          kind: 'section_viewed',
          section,
          sectionType: cleanLabel(ev.sectionType) ?? 'unknown',
        });
        break;
      }
      case 'pricing_viewed': {
        const section = cleanLabel(ev.section);
        if (!section) return null;
        events.push({ kind: 'pricing_viewed', section });
        break;
      }
      default:
        return null;
    }
  }

  return { state, events };
}

export async function processProposalTelemetry(
  config: ProcessProposalTelemetryConfig,
): Promise<ProcessProposalTelemetryResult> {
  const { surface, token } = config;
  if (!isValidProposalToken(token)) {
    return { ok: false, status: 404, reason: 'invalid token' };
  }

  // LoudFace team browsers marked with lf_internal=1 never trigger analytics or identify as the client.
  if (config.internalCookieValue === '1') {
    return { ok: true, status: 204, skippedInternal: true, captured: 0 };
  }

  const parsed = parseProposalTelemetryBody(config.body);
  if (!parsed) {
    return { ok: false, status: 400, reason: 'invalid telemetry payload' };
  }

  const gate = await config.fetchGate(token);
  if (!gate || !config.isLive(gate)) {
    return { ok: false, status: 404, reason: 'document not live' };
  }

  const unlocked = config.verifyCookie(config.accessCookieValue, token, gate.accessCode);
  const requiresUnlock =
    parsed.state === 'unlocked' || parsed.events.some((event) => event.kind !== 'opened');
  if (requiresUnlock && !unlocked) {
    return { ok: false, status: 403, reason: 'access cookie required' };
  }

  const meta = parsed.state === 'unlocked' ? await config.fetchMetadata(token) : null;

  const posthog = config.getPostHog();
  if (!posthog) {
    return { ok: true, status: 204, skippedInternal: false, captured: 0 };
  }

  const readerEmail = meta?.readerEmail?.trim().toLowerCase() || undefined;
  const readerName = meta?.preparedFor?.[0]?.trim() || undefined;
  const clientName = meta?.clientName?.trim() || undefined;
  const distinctId = readerEmail ?? `${surface}:${token}`;

  const base: Record<string, unknown> = {
    proposal_token: token,
    proposal_state: parsed.state,
    surface,
    internal: false,
    ...(clientName ? { client_name: clientName } : {}),
  };

  try {
    if (parsed.state === 'unlocked' && readerEmail) {
      posthog.identify({
        distinctId,
        properties: {
          email: readerEmail,
          ...(readerName ? { name: readerName } : {}),
          ...(clientName ? { company: clientName } : {}),
        },
      });
    }

    for (const event of parsed.events) {
      switch (event.kind) {
        case 'opened':
          posthog.capture({ distinctId, event: `${surface}_opened`, properties: base });
          break;
        case 'unlocked':
          posthog.capture({ distinctId, event: `${surface}_unlocked`, properties: base });
          break;
        case 'section_viewed':
          posthog.capture({
            distinctId,
            event: `${surface}_section_viewed`,
            properties: { ...base, section: event.section, section_type: event.sectionType },
          });
          break;
        case 'pricing_viewed':
          posthog.capture({
            distinctId,
            event: 'proposal_pricing_viewed',
            properties: { ...base, section: event.section },
          });
          break;
        default: {
          const exhaustive: never = event;
          throw new Error(`Unhandled telemetry event: ${JSON.stringify(exhaustive)}`);
        }
      }
    }

    await posthog.shutdown();
    return { ok: true, status: 204, skippedInternal: false, captured: parsed.events.length };
  } catch (error) {
    console.error(`[proposal-telemetry] PostHog capture failed for ${surface}/${token}:`, error);
    return { ok: false, status: 502, reason: 'telemetry capture failed' };
  }
}
