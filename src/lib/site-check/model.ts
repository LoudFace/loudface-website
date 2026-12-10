/**
 * The free Site Check (loudface.co/site-check): what a check is, the limits, and how the job's result becomes
 * what the report page and the public API show. No I/O here, so the rules are tested on their own
 * (src/lib/__tests__/site-check.test.ts). The check itself runs in loudface-spine (jobs/public_site_check.py);
 * its result arrives at /api/site-check/callback.
 */
import { SITE_ORIGIN } from '@/lib/agent-policy';

export const PAGE_LIMIT = 50;
export const CHECKS_PER_ACCOUNT_PER_DAY = 1;
/**
 * Zapier's app reviewers sign in as this address and run the action many times while testing the app, so its API
 * key gets more checks a day. API only: an API key proves the inbox (the account link is emailed), a typed web-form
 * email does not.
 */
const API_CHECKS_PER_DAY_BY_EMAIL: Readonly<Record<string, number>> = { 'integration-testing@zapier.com': 50 };

/** How many checks an account may start a day through one door (the web form or its API key). */
export function checksPerAccountPerDay(source: 'web' | 'api', email: string): number {
  return (source === 'api' && API_CHECKS_PER_DAY_BY_EMAIL[email]) || CHECKS_PER_ACCOUNT_PER_DAY;
}
export const CHECKS_PER_IP_PER_DAY = 3;
/** Every check costs Kernel browser time (about 2 cents in September 2026), so the whole site has a ceiling. */
export const CHECKS_PER_DAY = 200;
/** The job's picture links last 30 days, so a check is kept as long as its pictures. */
export const KEEP_DAYS = 30;
/** The job's workflow times out at 45 minutes; a check still running after this never reported back. */
export const GIVE_UP_MINUTES = 60;

export const CHECK_ID_LENGTH = 16;
export const CHECK_ID_PATTERN = /^[a-z0-9]{16}$/;

export const SEVERITIES = ['high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];
const isSeverity = (v: unknown): v is Severity => typeof v === 'string' && (SEVERITIES as readonly string[]).includes(v);
/** A severity word from trusted content; throws on anything else. */
export function toSeverity(s: string): Severity {
  if (!isSeverity(s)) throw new Error(`unknown severity ${s}`);
  return s;
}

/** The site's host name without a leading www., or the input when it does not parse. */
export function hostOf(site: string): string {
  try {
    return new URL(site).hostname.replace(/^www\./, '');
  } catch {
    return site;
  }
}

/** One problem, as jobs/public_site_check.py public_finding() sends it. */
export interface Finding {
  kind: string;
  severity: Severity;
  title: string;
  page_url: string | null;
  element: string | null;
  target_url: string | null;
  found_by: string | null;
  http_status: number | null;
  evidence: string | null;
  device: string | null;
  screenshot_url: string | null;
}

export interface CheckResult {
  site: string;
  pages_checked: number;
  pages_drawn: number;
  links_checked: number;
  targets_left_out: number;
  page_limit_reached: boolean;
  site_pushed_back: boolean;
  drawing_complete: boolean;
  findings: Finding[];
  seconds: number;
}

interface CheckBase {
  id: string;
  accountId: string;
  /** What the person typed, tidied (normaliseSite); the job decides whether it is a public website. */
  site: string;
  source: 'web' | 'api';
  createdAt: string;
}
export type Check =
  | (CheckBase & { status: 'running' })
  | (CheckBase & { status: 'finished'; finishedAt: string; result: CheckResult })
  | (CheckBase & { status: 'failed'; finishedAt: string; reason: string });

/** The job's message about a check, parsed. */
export type JobReport =
  | { checkId: string; status: 'finished'; result: CheckResult }
  | { checkId: string; status: 'failed'; reason: string };

/** The address to check from what a person typed: an http(s) address with a host name, or null. */
export function normaliseSite(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text || text.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || !url.hostname.includes('.')) return null;
  return url.toString();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function normaliseEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 320 && EMAIL.test(email) ? email : null;
}

/** A running check that has not reported back in GIVE_UP_MINUTES is shown as failed. */
export function settled(check: Check, now = Date.now()): Check {
  if (check.status !== 'running') return check;
  if (now - Date.parse(check.createdAt) < GIVE_UP_MINUTES * 60_000) return check;
  return { ...check, status: 'failed', finishedAt: new Date(now).toISOString(), reason: 'The check did not finish. Please run it again.' };
}

const isText = (v: unknown): v is string => typeof v === 'string';
const textOrNull = (v: unknown): string | null => (isText(v) ? v : null);
const count = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error('a count in the result is not a number');
  return v;
};

function parseFinding(raw: unknown): Finding {
  const f = (raw ?? {}) as Record<string, unknown>;
  if (!isText(f.title) || !isText(f.kind)) throw new Error('a finding has no title or kind');
  if (!isSeverity(f.severity)) throw new Error(`a finding has severity ${String(f.severity)}`);
  return {
    kind: f.kind,
    severity: f.severity,
    title: f.title,
    page_url: textOrNull(f.page_url),
    element: textOrNull(f.element),
    target_url: textOrNull(f.target_url),
    found_by: textOrNull(f.found_by),
    http_status: typeof f.http_status === 'number' && Number.isFinite(f.http_status) ? f.http_status : null,
    evidence: textOrNull(f.evidence),
    device: textOrNull(f.device),
    screenshot_url: textOrNull(f.screenshot_url),
  };
}

/** The job's callback body, checked field by field; throws on anything else. */
export function parseJobReport(body: unknown): JobReport {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isText(b.check_id)) throw new Error('the report has no check_id');
  if (b.status === 'failed') {
    if (!isText(b.reason)) throw new Error('a failed report has no reason');
    return { checkId: b.check_id, status: 'failed', reason: b.reason.slice(0, 500) };
  }
  if (b.status !== 'finished') throw new Error(`the report has status ${String(b.status)}`);
  if (!Array.isArray(b.findings)) throw new Error('a finished report has no findings list');
  return {
    checkId: b.check_id,
    status: 'finished',
    result: {
      site: isText(b.site) ? b.site : '',
      pages_checked: count(b.pages_checked),
      pages_drawn: count(b.pages_drawn),
      links_checked: count(b.links_checked),
      targets_left_out: count(b.targets_left_out),
      page_limit_reached: b.page_limit_reached === true,
      site_pushed_back: b.site_pushed_back === true,
      drawing_complete: b.drawing_complete === true,
      findings: b.findings.map(parseFinding),
      seconds: count(b.seconds),
    },
  };
}

export const reportUrl = (id: string) => `${SITE_ORIGIN}/site-check/r/${id}`;
/** A picture is served through the website: the job's own link names the Spine's storage host. */
export const shotPath = (id: string, index: number) => `/api/site-check/shot/${id}/${index}`;

/** A check as the public API returns it (docs at /site-check/docs). */
export function publicCheck(check: Check) {
  const base = {
    id: check.id,
    status: check.status,
    site: check.site,
    created_at: check.createdAt,
    report_url: reportUrl(check.id),
  };
  if (check.status === 'running') return base;
  if (check.status === 'failed') return { ...base, finished_at: check.finishedAt, reason: check.reason };
  const r = check.result;
  return {
    ...base,
    finished_at: check.finishedAt,
    pages_checked: r.pages_checked,
    links_checked: r.links_checked,
    problems: r.findings.length,
    findings: r.findings.map((f, i) => ({
      severity: f.severity,
      kind: f.kind,
      title: f.title,
      page_url: f.page_url,
      device: f.device,
      evidence: f.evidence,
      target_url: f.target_url,
      http_status: f.http_status,
      screenshot_url: f.screenshot_url ? `${SITE_ORIGIN}${shotPath(check.id, i)}` : null,
    })),
  };
}

/** Problems in the order the report reads them: high first, then those with a picture. */
export function orderedFindings(findings: Finding[]): { finding: Finding; index: number }[] {
  return findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => SEVERITIES.indexOf(a.finding.severity) - SEVERITIES.indexOf(b.finding.severity)
      || Number(!!b.finding.screenshot_url) - Number(!!a.finding.screenshot_url));
}

/** Only an http(s) address the site gave us becomes a link on our page. */
export function safeHref(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The network a visitor counts against: an IPv4 address as it is (also when written `::ffff:1.2.3.4` or with a
 * port), an IPv6 address as its /56 (its first three hextets plus the high byte of the fourth, `::` expanded).
 */
export function ipBucket(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/i.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const first = head ? head.split(':') : [];
  const last = tail === undefined ? [] : tail ? tail.split(':') : [];
  const hextets = tail === undefined ? first : [...first, ...Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0'), ...last];
  const fourth = ((Number.parseInt(hextets[3] ?? '0', 16) || 0) & 0xff00).toString(16);
  return `${hextets.slice(0, 3).join(':')}:${fourth}::/56`;
}
