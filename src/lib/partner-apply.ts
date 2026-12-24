import { createHash } from 'node:crypto';
import { isInternalEmail } from './site-contact';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Form answer -> the CRM's option value (loudface-crm scripts/partner_application_schema.py). Change both together. */
const INDUSTRY_OPTIONS: Record<string, string> = { 'B2B SaaS': 'B2B_SAAS', 'B2B Product': 'B2B_PRODUCT', D2C: 'D2C' };
const ACV_OPTIONS: Record<string, string> = {
  '$100 - $1K': 'USD_100_1K',
  '$1K - $5K': 'USD_1K_5K',
  '$5K - $10K': 'USD_5K_10K',
  '$10K - $50K': 'USD_10K_50K',
  '$50K+': 'USD_50K_PLUS',
};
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
 * Normalize a user-typed URL. Prepends `https://` to scheme-less URLs (e.g.
 * `linkedin.com/in/yourname`) so the CRM stores a working link, and rejects
 * non-HTTP(S) schemes or malformed hosts.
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
  if (industryStrings.length === 0 || industryStrings.length !== industry.length || !industryStrings.every((i) => Object.hasOwn(INDUSTRY_OPTIONS, i))) {
    return { ok: false, message: 'Invalid industry selection.' };
  }

  if (!Object.hasOwn(ACV_OPTIONS, acv)) {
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

/** The same address always gives the same record id, so a retry or a second application updates one record. */
function applicationId(email: string): string {
  const hex = createHash('sha256').update(`partner-application:${email}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The CRM's Partner application record. Skipped answers go as null, so a second application clears the old ones. */
export function buildPartnerRecord(s: PartnerApplicationPayload, appliedAt: Date): Record<string, unknown> {
  const link = (url: string, label: string) => ({ primaryLinkUrl: url, primaryLinkLabel: url && label });
  return {
    id: applicationId(s.email),
    name: s.fullName,
    // Our own tests, the weekly site check included, stay out of the list of people waiting for an answer.
    status: isInternalEmail(s.email) ? 'TEST' : 'NEW',
    appliedAt: appliedAt.toISOString(),
    email: { primaryEmail: s.email },
    linkedin: link(s.linkedin, 'LinkedIn'),
    website: link(s.website, 'Website'),
    industry: s.industry.map((answer) => INDUSTRY_OPTIONS[answer]),
    clientValue: ACV_OPTIONS[s.acv],
    socialPromo: s.socialPromo?.toUpperCase() ?? null,
    webinar: s.webinar?.toUpperCase() ?? null,
  };
}
