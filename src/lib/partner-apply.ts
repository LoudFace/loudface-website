const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INDUSTRY_VALUES = new Set(['B2B SaaS', 'B2B Product', 'D2C']);
const ACV_VALUES = new Set([
  '$100 - $1K',
  '$1K - $5K',
  '$5K - $10K',
  '$10K - $50K',
  '$50K+',
]);
const YES_NO_MAYBE = new Set(['Yes', 'No', 'Maybe']);
const MAX_URL_LENGTH = 256;

export interface PartnerApplicationPayload {
  fullName: string;
  email: string;
  linkedin: string;
  website: string;
  industry: string[];
  acv: string;
  socialPromo: string | null;
  webinar: string | null;
}

export type ValidatedPartnerApplication =
  | { ok: true; submission: PartnerApplicationPayload }
  | { ok: false; message: string };

/**
 * Normalize a user-typed URL for Notion `{ url }` properties.
 * Prepends `https://` to scheme-less URLs (e.g. `linkedin.com/in/yourname`)
 * so Notion never rejects bare domains with HTTP 400, and rejects non-HTTP(S)
 * schemes or malformed hosts.
 */
export function normalizePartnerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH || /\s/.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname;
  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.')) return null;
  return parsed.href;
}

export function validatePartnerApplication(body: unknown): ValidatedPartnerApplication {
  const {
    fullName,
    email,
    linkedin,
    website,
    industry,
    acv,
    socialPromo,
    webinar,
  } = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  if (
    typeof fullName !== 'string' ||
    typeof email !== 'string' ||
    typeof linkedin !== 'string' ||
    typeof acv !== 'string' ||
    !Array.isArray(industry)
  ) {
    return { ok: false, message: 'Missing required fields.' };
  }

  if (!fullName.trim() || !linkedin.trim()) {
    return { ok: false, message: 'Missing required fields.' };
  }

  if (!EMAIL_REGEX.test(email.trim())) {
    return { ok: false, message: 'Please enter a valid email address.' };
  }

  const normalizedLinkedin = normalizePartnerUrl(linkedin);
  if (!normalizedLinkedin) {
    return { ok: false, message: 'Please enter a valid LinkedIn profile URL.' };
  }

  let normalizedWebsite = '';
  if (typeof website === 'string' && website.trim()) {
    const parsedWebsite = normalizePartnerUrl(website);
    if (!parsedWebsite) {
      return { ok: false, message: 'Please enter a valid website URL.' };
    }
    normalizedWebsite = parsedWebsite;
  }

  const industryStrings = industry.filter((i): i is string => typeof i === 'string');
  if (industryStrings.length === 0 || industryStrings.length !== industry.length || !industryStrings.every((i) => INDUSTRY_VALUES.has(i))) {
    return { ok: false, message: 'Invalid industry selection.' };
  }

  if (!ACV_VALUES.has(acv)) {
    return { ok: false, message: 'Invalid ACV selection.' };
  }

  if (socialPromo && (typeof socialPromo !== 'string' || !YES_NO_MAYBE.has(socialPromo))) {
    return { ok: false, message: 'Invalid social promo selection.' };
  }
  if (webinar && (typeof webinar !== 'string' || !YES_NO_MAYBE.has(webinar))) {
    return { ok: false, message: 'Invalid webinar selection.' };
  }

  return {
    ok: true,
    submission: {
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      linkedin: normalizedLinkedin,
      website: normalizedWebsite,
      industry: industryStrings,
      acv,
      socialPromo: typeof socialPromo === 'string' && socialPromo ? socialPromo : null,
      webinar: typeof webinar === 'string' && webinar ? webinar : null,
    },
  };
}

export function buildPartnerNotionProperties(s: PartnerApplicationPayload): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    'Full Name': {
      title: [{ type: 'text', text: { content: s.fullName } }],
    },
    Email: { email: s.email },
    'LinkedIn Profile': { url: s.linkedin },
    Industry: {
      multi_select: s.industry.map((name) => ({ name })),
    },
    'Avg ACV of Clients': { select: { name: s.acv } },
    'Application Status': { select: { name: 'Pending Review' } },
  };

  if (s.website) {
    properties['Website / Portfolio'] = { url: s.website };
  }
  if (s.socialPromo) {
    properties['Open to Social Media Promotion?'] = {
      select: { name: s.socialPromo },
    };
  }
  if (s.webinar) {
    properties['Open to Speaking at Webinars?'] = {
      select: { name: s.webinar },
    };
  }

  return properties;
}
