export const FIRST_TOUCH_COOKIE = 'lf_first_touch';
export const FIRST_TOUCH_MAX_AGE = 60 * 60 * 24 * 30;

export type FirstTouch = {
  source: string;
  channel: 'ai' | 'search' | 'social' | 'referral' | 'paid';
  referrerHost?: string;
  landingPath: string;
};

const PAID_MEDIUM = /^(cpc|ppc|paid|paid[-_ ]?social|paid[-_ ]?search|display|cpm|retargeting)$/i;
const ORGANIC_MEDIUM = /^(organic|organic[-_ ]?social|organic[-_ ]?search|social|referral|email)$/i;

function hasTooManyDigits(value: string): boolean {
  return value.replace(/\D/g, '').length >= 7;
}

const providers: [string, Exclude<FirstTouch['channel'], 'paid'>, string[]][] = [
  ['chatgpt', 'ai', ['chatgpt.com', 'chat.openai.com']],
  ['perplexity', 'ai', ['perplexity.ai']],
  ['claude', 'ai', ['claude.ai']],
  ['gemini', 'ai', ['gemini.google.com', 'bard.google.com', 'notebooklm.google.com', 'aistudio.google.com']],
  ['copilot', 'ai', ['copilot.microsoft.com']],
  ['grok', 'ai', ['grok.com']],
  ['google', 'search', []],
  ['bing', 'search', ['bing.com']],
  ['duckduckgo', 'search', ['duckduckgo.com']],
  ['yahoo', 'search', ['search.yahoo.com']],
  ['linkedin', 'social', ['linkedin.com', 'lnkd.in']],
  ['x', 'social', ['x.com', 'twitter.com', 't.co']],
  ['youtube', 'social', ['youtube.com', 'youtu.be']],
  ['reddit', 'social', ['reddit.com']],
  ['quora', 'social', ['quora.com']],
  ['meta', 'social', ['facebook.com', 'instagram.com', 'l.instagram.com']],
];

function provider(host: string, utm = false) {
  return providers.find(([source, , domains]) =>
    (utm && (source === host || (source === 'gemini' && host === 'bard'))) ||
    domains.some(domain => host === domain || host.endsWith('.' + domain) ||
      (utm && domain === host + '.com')) ||
    (source === 'google' && /^(?:www\.|m\.|search\.)?google\.(com|cat|[a-z]{2}|(?:com|co)\.[a-z]{2})$/.test(host))
  );
}

function externalHost(host: string): boolean {
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/.test(host) &&
    !/(^|\.)(loudface\.co|localhost)$/.test(host) && !hasTooManyDigits(host);
}

function cleanUtmSource(raw: string | null | undefined): string | undefined {
  const value = raw?.trim().toLowerCase();
  if (!value || value === 'website' || value === 'direct' || hasTooManyDigits(value)) return;
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value) ? value : undefined;
}

function readHost(referrer: string | null): string | undefined {
  if (!referrer) return;
  try {
    const url = new URL(referrer);
    const host = url.hostname.replace(/\.$/, '');
    if (/^https?:$/.test(url.protocol) && externalHost(host)) return host;
  } catch {
    // A malformed Referer still allows attribution from a known utm_source.
    return;
  }
}

// Keep public slugs only. Never store gated proposal, audit or feedback tokens.
export function cleanLandingPath(value: string): string {
  const path = value.split(/[?#]/, 1)[0];
  if (!/^\/[a-z0-9/_-]*$/i.test(path) || /\d{7}|[a-z0-9]{32}/i.test(path)) return '/';
  return path.replace(/^\/(p|a|fb|feedback)\/.*/i, '/$1').slice(0, 120);
}

export function classifyFirstTouch(
  referrer: string | null,
  utmSource: string | null,
  pathname: string,
  options?: { utmMedium?: string | null; clickId?: 'gclid' | 'fbclid' | null; hasPaidClickId?: boolean },
): FirstTouch | undefined {
  const host = readHost(referrer);
  const rawUtm = cleanUtmSource(utmSource);
  // Explicit recognized campaign sources take precedence over redirect hosts.
  const match = (rawUtm ? provider(rawUtm, true) : undefined) ?? (host ? provider(host) : undefined);
  const clickSource = options?.clickId === 'gclid' ? 'google' : options?.clickId === 'fbclid' ? 'meta' : undefined;
  const source = match?.[0] ?? rawUtm ?? host?.replace(/^www\./, '').slice(0, 64) ?? clickSource;
  if (!source) return;
  const medium = options?.utmMedium?.trim() ?? '';
  const hasExplicitPaidMedium = Boolean(medium && PAID_MEDIUM.test(medium));
  const hasExplicitOrganicMedium = Boolean(medium && ORGANIC_MEDIUM.test(medium));
  const hasClickId = Boolean(options?.clickId || options?.hasPaidClickId);
  const isPaid = hasExplicitPaidMedium || (hasClickId && !hasExplicitOrganicMedium);
  const channel: FirstTouch['channel'] = isPaid ? 'paid' : (match?.[1] ?? 'referral');
  return {
    source, channel,
    ...(host && host.length <= 100 ? { referrerHost: host } : {}),
    landingPath: cleanLandingPath(pathname),
  };
}

// Use cookie-safe separators so Next's percent encoding cannot expand the value.
export function serializeFirstTouch(touch: FirstTouch): string {
  const { source, channel, referrerHost = '' } = touch;
  const landingPath = cleanLandingPath(touch.landingPath);
  return `${source}~${channel}~${referrerHost}~${landingPath.replaceAll('/', '!')}`.slice(0, 200);
}

export function parseFirstTouch(raw?: string | null): FirstTouch | undefined {
  if (!raw || raw.length > 200) return;
  const [source, channel, host, path, extra] = raw.split('~');
  if (!path || extra !== undefined || !/^[a-z0-9._-]{1,64}$/.test(source)) return;
  if (hasTooManyDigits(source)) return;
  if (host && (!externalHost(host) || host.length > 100)) return;
  const landingPath = path.replaceAll('!', '/');
  if (cleanLandingPath(landingPath) !== landingPath) return;
  if (channel !== 'ai' && channel !== 'search' && channel !== 'social' && channel !== 'referral' && channel !== 'paid') return;
  return { source, channel, ...(host ? { referrerHost: host } : {}), landingPath };
}
