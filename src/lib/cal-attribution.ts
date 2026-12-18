import { FIRST_TOUCH_COOKIE, classifyFirstTouch, parseFirstTouch } from './first-touch';
import { ensurePostHog } from './posthog-client';

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
const CAL_METADATA_VALUE_LIMIT = 500;
const UTM_VALUE_LIMIT = 100;
const LANDING_ATTR_STORAGE_KEY = 'lf_landing_attr';
const FBCLID_PARAM = 'fbclid';

export const CAL_BOOKING_LAYOUT = 'month_view' as const;
export const INTRO_CALL_LINK = 'arnelbukva/loudface-intro-call';
export const INTRO_CALL_UTM_DEFAULTS = {
  utm_source: 'website',
  utm_medium: 'embed',
  utm_campaign: 'intro_call',
} as const;

export interface StoredAttribution {
  utm: Record<string, string>;
  fbc?: string;
}

export function readBrowserCookie(name: string, cookieString?: string): string | undefined {
  const source = cookieString ?? (typeof document !== 'undefined' ? document.cookie : '');
  if (!source) return undefined;
  const prefix = `${name}=`;
  const part = source
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix));
  const value = part?.slice(prefix.length);
  return value ? value.slice(0, CAL_METADATA_VALUE_LIMIT) : undefined;
}

export function extractUtmsFromSearch(search: string): Record<string, string> {
  const params = new URLSearchParams(search);
  const out: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim();
    if (value) out[key] = value.slice(0, UTM_VALUE_LIMIT);
  }
  return out;
}

export function buildFbcFromFbclid(fbclid: string | null | undefined, nowMs = Date.now()): string | undefined {
  const trimmed = fbclid?.trim();
  if (!trimmed) return undefined;
  return `fb.1.${nowMs}.${trimmed}`.slice(0, CAL_METADATA_VALUE_LIMIT);
}

/** Resolve Meta's fbc click identifier from `_fbc` cookie -> URL `?fbclid` -> session fallback. */
export function resolveFbc(options: {
  search?: string;
  cookieString?: string;
  storedFbc?: string;
  nowMs?: number;
}): string | undefined {
  const fbclid = options.search ? new URLSearchParams(options.search).get(FBCLID_PARAM) : null;
  return (
    readBrowserCookie('_fbc', options.cookieString) ??
    buildFbcFromFbclid(fbclid, options.nowMs) ??
    options.storedFbc
  );
}

export function readSessionAttribution(): StoredAttribution {
  if (typeof window === 'undefined') return { utm: {} };
  try {
    const raw = window.sessionStorage.getItem(LANDING_ATTR_STORAGE_KEY);
    if (!raw) return { utm: {} };
    const parsed = JSON.parse(raw) as Partial<StoredAttribution>;
    const utm: Record<string, string> = {};
    if (parsed.utm && typeof parsed.utm === 'object') {
      for (const key of UTM_KEYS) {
        const val = parsed.utm[key];
        if (typeof val === 'string' && val.trim()) utm[key] = val.trim().slice(0, UTM_VALUE_LIMIT);
      }
    }
    const fbc = typeof parsed.fbc === 'string' && parsed.fbc.trim()
      ? parsed.fbc.trim().slice(0, CAL_METADATA_VALUE_LIMIT)
      : undefined;
    return { utm, ...(fbc ? { fbc } : {}) };
  } catch {
    return { utm: {} };
  }
}

/**
 * Persist landing-page UTM parameters and Meta fbclid in sessionStorage so a
 * Meta-ad visitor who navigates across internal links before booking keeps
 * their attribution on CalEmbed and CalHandler.
 */
export function captureLandingAttribution(nowMs = Date.now()): StoredAttribution {
  if (typeof window === 'undefined') return { utm: {} };
  const existing = readSessionAttribution();
  const freshUtm = extractUtmsFromSearch(window.location.search);
  const freshFbc = buildFbcFromFbclid(new URLSearchParams(window.location.search).get(FBCLID_PARAM), nowMs);

  const merged: StoredAttribution = {
    utm: Object.keys(freshUtm).length > 0 ? freshUtm : existing.utm,
    ...(freshFbc || existing.fbc ? { fbc: freshFbc ?? existing.fbc } : {}),
  };

  if (Object.keys(merged.utm).length > 0 || merged.fbc) {
    try {
      window.sessionStorage.setItem(LANDING_ATTR_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Private mode can refuse storage; current-page attribution still works.
    }
  }
  return merged;
}

export type CalTracking = Partial<Record<(typeof UTM_KEYS)[number], string>>;

export interface CalUtmPayload {
  tracking?: Partial<Record<(typeof UTM_KEYS)[number], unknown>>;
  responses?: Record<string, { value?: unknown }>;
  metadata?: Record<string, unknown>;
}

function nonEmptyTrimmed(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * Read UTMs from a Cal.com webhook payload.
 * Cal.com strips top-level embed utm_* params unless hidden custom questions exist,
 * whereas metadata[utm_*] keys emitted by buildCalBookingConfig() arrive in payload.metadata.
 */
export function extractCalWebhookUtm(payload: CalUtmPayload | undefined): CalTracking {
  const out: CalTracking = {};
  for (const key of UTM_KEYS) {
    const val =
      nonEmptyTrimmed(payload?.tracking?.[key]) ??
      nonEmptyTrimmed(payload?.responses?.[key]?.value) ??
      nonEmptyTrimmed(payload?.metadata?.[key]);
    if (val) out[key] = val;
  }
  return out;
}

export interface CalBookingConfigOptions {
  defaults: {
    utm_source: string;
    utm_medium: string;
    utm_campaign: string;
    utm_content: string;
  };
  search?: string;
  cookieString?: string;
  storedUtm?: Record<string, string>;
  storedFbc?: string;
  userAgent?: string;
  sourceUrl?: string;
  clientIp?: string;
  nowMs?: number;
  extra?: Record<string, string>;
}

/**
 * Build the Cal.com embed/modal config object with preserved incoming UTMs
 * and Meta CAPI match fields (fbp, fbc, ua, src, ip).
 */
export function buildCalBookingConfig(options: CalBookingConfigOptions): Record<string, string> {
  const {
    defaults,
    search = '',
    cookieString = '',
    storedUtm,
    storedFbc,
    userAgent,
    sourceUrl,
    clientIp,
    nowMs = Date.now(),
    extra,
  } = options;

  const urlUtm = extractUtmsFromSearch(search);
  const utm = Object.keys(urlUtm).length > 0 ? urlUtm : storedUtm ?? {};

  const fbp = readBrowserCookie('_fbp', cookieString);
  const fbc = resolveFbc({ search, cookieString, storedFbc, nowMs });

  const cookie = readBrowserCookie(FIRST_TOUCH_COOKIE, cookieString);
  const location = typeof window !== 'undefined' ? window.location : undefined;
  const searchParams = new URLSearchParams(options.search ?? location?.search ?? '');
  const touch = parseFirstTouch(cookie) ?? classifyFirstTouch(
    typeof document !== 'undefined' ? document.referrer : null,
    utm.utm_source ?? searchParams.get('utm_source'),
    location?.pathname ?? defaults.utm_content,
    {
      utmMedium: utm.utm_medium ?? searchParams.get('utm_medium'),
      clickId: searchParams.get('gclid')
        ? 'gclid'
        : searchParams.get('fbclid')
          ? 'fbclid'
          : null,
    },
  );

  const cleanUa = userAgent?.trim().slice(0, 300);
  const cleanSrc = sourceUrl?.trim().slice(0, 200);
  const cleanIp = clientIp?.trim();

  const utmSource = utm.utm_source || defaults.utm_source;
  const utmMedium = utm.utm_medium || defaults.utm_medium;
  const utmCampaign = utm.utm_campaign || defaults.utm_campaign;
  const utmContent = utm.utm_content || defaults.utm_content;

  // Cal.com strips top-level utm_* embed params from webhook payloads unless hidden custom
  // questions exist, whereas metadata[...] keys are always forwarded in payload.metadata.
  // Emit both so Cal.com analytics and /api/webhooks/cal both receive intact attribution.
  return {
    layout: CAL_BOOKING_LAYOUT,
    ...(extra ?? {}),
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    utm_content: utmContent,
    ...(utm.utm_term ? { utm_term: utm.utm_term } : {}),
    'metadata[utm_source]': utmSource,
    'metadata[utm_medium]': utmMedium,
    'metadata[utm_campaign]': utmCampaign,
    'metadata[utm_content]': utmContent,
    ...(utm.utm_term ? { 'metadata[utm_term]': utm.utm_term } : {}),
    ...(touch && {
      'metadata[first_touch_source]': touch.source,
      'metadata[first_touch_channel]': touch.channel,
      'metadata[first_touch_path]': touch.landingPath,
      ...(touch.referrerHost && { 'metadata[first_touch_referrer]': touch.referrerHost }),
    }),
    ...(fbp ? { 'metadata[fbp]': fbp } : {}),
    ...(fbc ? { 'metadata[fbc]': fbc } : {}),
    ...(cleanUa ? { 'metadata[ua]': cleanUa } : {}),
    ...(cleanSrc ? { 'metadata[src]': cleanSrc } : {}),
    ...(cleanIp ? { 'metadata[ip]': cleanIp } : {}),
  };
}

/** Browser-side helper shared by CalEmbed and CalHandler for the main intro-call booker. */
export function buildIntroCallConfig(
  currentPath: string,
  clientIp?: string,
  extra?: Record<string, string>,
): Record<string, string> {
  const stored = captureLandingAttribution();
  return buildCalBookingConfig({
    defaults: {
      ...INTRO_CALL_UTM_DEFAULTS,
      utm_content: currentPath,
    },
    search: window.location.search,
    cookieString: document.cookie,
    storedUtm: stored.utm,
    storedFbc: stored.fbc,
    userAgent: window.navigator.userAgent,
    sourceUrl: `${window.location.origin}${currentPath}`,
    clientIp,
    extra,
  });
}

let cachedClientIp: string | undefined;
let clientIpPromise: Promise<string | undefined> | null = null;

export function getCachedClientIp(): string | undefined {
  return cachedClientIp;
}

/**
 * Lazily fetch the visitor's own IP from /api/client-ip once per page session.
 * Bounded by a short timeout so booking embeds never stall if the lookup fails.
 */
export function fetchClientIp(): Promise<string | undefined> {
  if (typeof window === 'undefined') return Promise.resolve(undefined);
  if (cachedClientIp) return Promise.resolve(cachedClientIp);
  if (!clientIpPromise) {
    clientIpPromise = fetch('/api/client-ip', {
      cache: 'no-store',
      signal: AbortSignal.timeout(1200),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ ip?: unknown }>;
      })
      .then((data) => {
        if (typeof data?.ip === 'string' && data.ip.trim()) {
          cachedClientIp = data.ip.trim();
        }
        return cachedClientIp;
      })
      .catch((err) => {
        console.warn('[cal-attribution] /api/client-ip lookup failed:', err);
        clientIpPromise = null;
        return undefined;
      });
  }
  return clientIpPromise;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function extractCalBookingAttendee(event: unknown): { email: string; name?: string } | null {
  if (!isRecord(event) || !isRecord(event.detail) || !isRecord(event.detail.data)) return null;
  const booking = event.detail.data.booking;
  if (!isRecord(booking) || !Array.isArray(booking.attendees)) return null;
  const attendee = booking.attendees[0];
  if (!isRecord(attendee)) return null;
  const email = typeof attendee.email === 'string' ? attendee.email.toLowerCase().trim() : '';
  if (!email) return null;
  const name = typeof attendee.name === 'string' && attendee.name.trim() ? attendee.name.trim() : undefined;
  return { email, ...(name ? { name } : {}) };
}

/**
 * Stitch the anonymous browser PostHog session (lf_did) to the attendee's
 * email so prior pageviews merge into the server webhook's email-keyed person.
 * Never calls posthog.capture() — /api/webhooks/cal owns call_booked.
 */
export function identifyPostHogAttendee(email: string | undefined, name?: string): void {
  const normalized = email?.toLowerCase().trim();
  if (!normalized) return;
  const cleanName = name?.trim();
  void ensurePostHog().then((posthog) => {
    posthog?.identify(normalized, {
      email: normalized,
      ...(cleanName ? { name: cleanName } : {}),
    });
  });
}

export function identifyCalBooking(event: unknown): void {
  try {
    const attendee = extractCalBookingAttendee(event);
    if (!attendee) return;
    identifyPostHogAttendee(attendee.email, attendee.name);
  } catch (err) {
    console.warn('[cal-attribution] bookingSuccessful handler error', err);
  }
}
