/**
 * Cookie-consent state — single source of truth for whether non-essential
 * tracking (PostHog, Meta Pixel) may run.
 *
 * Model:
 * - EEA/UK/CH visitors: opt-in. Nothing loads until they accept the banner.
 * - Everywhere else (and missing/unknown geo headers such as corporate VPNs
 *   or proxies): opt-out. Tracking loads by default (US disclosure standard),
 *   but a stored "denied" choice or a Global Privacy Control signal is honored.
 *
 * The region verdict is computed server-side in the route-group layouts
 * (cf-ipcountry / x-vercel-ip-country) and exposed to client code as a
 * `data-lf-cr` attribute ("1" = consent required, "0" = not required).
 * The choice itself lives in a first-party cookie so it survives reloads
 * and is shared by every reader (banner, PostHog loader, prefs control).
 */

export type ConsentValue = 'granted' | 'denied';

export const CONSENT_COOKIE = 'lf_consent';
export const POSTHOG_DISTINCT_ID_COOKIE = 'lf_did';
/** Fired on window whenever the stored choice changes. detail: { value } */
export const CONSENT_EVENT = 'lf-consent-change';
/** DOM attribute opting a surface (e.g. /audit) into cookieless memory-only PostHog when unconsented. */
export const POSTHOG_MODE_ATTR = 'data-lf-ph-mode';
export const POSTHOG_MEMORY_MODE = 'memory';

export type PostHogPersistenceMode = 'default' | 'memory' | 'disabled';

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 12 months, then we re-ask

/** EEA + UK + Switzerland — where opt-in consent applies. */
const CONSENT_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR',
  'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK',
  'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH',
]);

/** Server-safe country lookup: Cloudflare fronts loudface.co; Vercel covers direct traffic. */
export function readRequestCountry(headers: Pick<Headers, 'get'>): string | undefined {
  return headers.get('cf-ipcountry') ?? headers.get('x-vercel-ip-country') ?? undefined;
}

/**
 * Server-safe. True only for known EEA/UK/CH country codes; missing or unknown
 * ('XX'/'T1') geo headers fail open so non-EEA corporate-VPN/proxy buyers are
 * not misclassified as EEA opt-in.
 */
export function countryRequiresConsent(country: string | null | undefined): boolean {
  if (!country || country.length !== 2) return false;
  return CONSENT_COUNTRIES.has(country.toUpperCase());
}

/**
 * Pure policy decision for client-side PostHog initialization:
 * - 'default': tracking is allowed (cookies/localStorage permitted)
 * - 'memory': opt-in region with no choice yet on a cookieless-enabled surface (/audit) —
 *   zero cookies or localStorage written, while still honoring explicit denial or GPC
 * - 'disabled': do not initialize PostHog
 */
export function resolvePostHogMode(input: {
  storedConsent: ConsentValue | null;
  gpc: boolean;
  regionRequiresConsent: boolean;
  allowMemoryOnly: boolean;
}): PostHogPersistenceMode {
  if (input.storedConsent === 'granted') return 'default';
  if (input.storedConsent === 'denied' || input.gpc) return 'disabled';
  if (!input.regionRequiresConsent) return 'default';
  return input.allowMemoryOnly ? 'memory' : 'disabled';
}

export function getStoredConsent(): ConsentValue | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${CONSENT_COOKIE}=(granted|denied)`));
  return match ? (match[1] as ConsentValue) : null;
}

export function storeConsent(value: ConsentValue): void {
  if (typeof document === 'undefined') return;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_COOKIE}=${value}; Max-Age=${COOKIE_MAX_AGE}; Path=/; SameSite=Lax${secure}`;
  // localStorage mirror exists only to make other open tabs hear about the
  // change ("storage" events fire cross-tab; cookie writes don't). The cookie
  // stays the source of truth.
  try {
    window.localStorage.setItem(CONSENT_COOKIE, value);
  } catch {
    // Storage can be unavailable (private mode) — cross-tab sync degrades, that's all.
  }
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: { value } }));
}

/** Global Privacy Control — a browser-level "don't sell/share" signal. */
export function hasGPCSignal(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

/** True when the visitor's region defaults to opt-in consent ("1") — read
 *  from the data-lf-cr attribute the layouts render. Missing attribute
 *  (route group without the flag) → true, the safe default. */
export function regionRequiresConsent(): boolean {
  if (typeof document === 'undefined') return true;
  return document.querySelector('[data-lf-cr]')?.getAttribute('data-lf-cr') !== '0';
}

/**
 * The one question every cookie-backed tracker asks before loading.
 * Explicit choice wins; otherwise GPC blocks; otherwise the region default.
 */
export function isTrackingAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    resolvePostHogMode({
      storedConsent: getStoredConsent(),
      gpc: hasGPCSignal(),
      regionRequiresConsent: regionRequiresConsent(),
      allowMemoryOnly: false,
    }) === 'default'
  );
}
