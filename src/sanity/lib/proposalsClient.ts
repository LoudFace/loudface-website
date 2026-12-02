import 'server-only';
import { createClient } from 'next-sanity';
import type { PortableTextBlock } from '@portabletext/types';
import type { PrivateDocMetadata } from '@/lib/private-doc-unlock';
import type { ProposalCommitmentOption } from '@/lib/proposal-pricing';

export type { ProposalCommitmentOption };

/**
 * The PRIVATE proposals dataset — server only.
 *
 * The marketing dataset (`production`) is public: anyone with the project ID
 * can read every document in it. Proposal pricing must never live there, so
 * proposals sit in a separate dataset with `aclMode: private`, readable only
 * with a token.
 *
 * `import 'server-only'` at the top is the guard: importing this module from
 * anything that ships to the browser is a build error, not a leak.
 *
 * Env:
 *   SANITY_PROPOSALS_TOKEN    read token for the private dataset (required)
 *   SANITY_PROPOSALS_DATASET  dataset name (defaults to `proposals`)
 */

const API_VERSION = '2025-03-29';

let cached: ReturnType<typeof createClient> | null = null;

function getProposalsClient() {
  if (cached) return cached;

  const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
  const token = process.env.SANITY_PROPOSALS_TOKEN;
  const dataset = process.env.SANITY_PROPOSALS_DATASET || 'proposals';

  if (!projectId || !token) return null;

  cached = createClient({
    projectId,
    dataset,
    apiVersion: API_VERSION,
    // The CDN caches by dataset+query and we are reading gated content on a
    // per-request basis. Always go to the Content Lake.
    useCdn: false,
    perspective: 'published',
    token,
    stega: false,
  });

  return cached;
}

/* ── Shapes ───────────────────────────────────────────────────────────── */

export type ProposalStatus = 'draft' | 'sent' | 'accepted' | 'expired';

/** Everything the gate needs, and NOTHING a reader would want to see. */
export interface ProposalGate {
  token: string;
  accessCode: string;
  validUntil: string;
  status: ProposalStatus;
}

export interface ProposalTier {
  _key: string;
  name: string;
  price: string;
  /** The usual price, drawn struck through beside `price`. */
  wasPrice?: string;
  cadence?: string;
  description?: string;
  recommended?: boolean;
}

export interface ProposalBullet {
  _key: string;
  lead?: string;
  text: string;
}

export interface ProposalTimelineItem {
  _key: string;
  label: string;
  body: string;
  kind?: 'execution';
}

export interface ProposalEngagementExample {
  label?: string;
  goal: string;
  workstreams: Array<{ _key: string; label: string; body: string }>;
  outcome: string;
  returnLabel?: string;
}

export interface ProposalTableRow {
  _key: string;
  cells: string[];
}

export type ProofTone = 'light' | 'dark';

/** Trustpilot stays in proposals only: /p/<token> pages are private, behind an access code and noindex (Arnel, 6 Nov 2026). The public site keeps no Trustpilot rating or review text (warnings 27 Oct and 3 Nov 2026). */
export type ReviewPlatformName = 'clutch' | 'google' | 'trustpilot';

export interface ProposalMetric {
  _key: string;
  value: string;
  label: string;
  source?: string;
}

export interface ProposalVideoTestimonial {
  _key: string;
  quote: string;
  name?: string;
  role?: string;
  company?: string;
  videoUrl?: string;
  posterUrl?: string;
  orientation?: 'landscape' | 'portrait';
  duration?: string;
}

export interface ProposalReviewPlatform {
  _key: string;
  platform: ReviewPlatformName;
  rating: number;
  reviewCount: number;
  note?: string;
  url: string;
}

export interface ProposalReview {
  _key: string;
  title?: string;
  body: string;
  author?: string;
  company?: string;
  platform?: ReviewPlatformName;
  date?: string;
}

export interface ProposalSlider {
  min: number;
  max: number;
  step?: number;
  value: number;
  note?: string;
}

export interface ProposalForecastAssumptions {
  aiQuestionsPerMonth: number;
  aiClickRate: number;
  googleCtr: number;
  ramp?: number[];
}

export type ProposalBand = 'plain' | 'white' | 'tint' | 'dark';

export type ProposalSection =
  | {
      _key: string;
      _type: 'richTextSection';
      heading?: string;
      body: PortableTextBlock[];
      /** Design-work mosaic only: sample names in the order to show them, first one large. */
      work?: string[];
    }
  | {
      _key: string;
      _type: 'tableSection';
      heading?: string;
      columns?: string[];
      rows: ProposalTableRow[];
      note?: string;
    }
  | {
      _key: string;
      _type: 'pricingTiersSection';
      heading?: string;
      band?: ProposalBand;
      tiers: ProposalTier[];
      commitments?: ProposalCommitmentOption[];
      upfrontDiscountPct?: number;
      anchor?: string;
      note?: string;
    }
  | {
      _key: string;
      _type: 'timelineSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      variant?: 'engagementLoop';
      gateLabel?: string;
      gate?: { body?: string; items?: string[] };
      showWeek?: boolean;
      illustrativeExample?: ProposalEngagementExample;
      items: ProposalTimelineItem[];
    }
  | {
      _key: string;
      _type: 'bulletListSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      variant?: 'workingTogether';
      items: ProposalBullet[];
    }
  | {
      _key: string;
      _type: 'caseProofSection';
      heading?: string;
      intro?: string;
      slugs: string[];
      chartsPerCase?: number;
    }
  | {
      _key: string;
      _type: 'metricsSection';
      heading?: string;
      tone?: ProofTone;
      intro?: string;
      metrics: ProposalMetric[];
    }
  | {
      _key: string;
      _type: 'askAiSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      questions: Array<{ _key: string; question: string; short?: string; vendors: Array<{ _key: string; name: string; share: number }> }>;
    }
  | {
      _key: string;
      _type: 'standingSection';
      heading?: string;
      band?: ProposalBand;
      stats?: Array<{ _key: string; value: string; label: string; lead?: boolean }>;
      gapHeading?: string;
      gap?: Array<{ _key: string; pageType: string; citations: number; coverage?: string; tone?: 'gap' | 'asset' }>;
      closing?: string;
    }
  | {
      _key: string;
      _type: 'chartsSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      boards: Array<{
        _key: string;
        label: string;
        source?: string;
        panels: Array<{
          _key: string;
          kind: 'trend' | 'bars' | 'hbars' | 'ring';
          title: string;
          headline?: string;
          caption?: string;
          unit?: '%' | '';
          seriesLabel?: string;
          /** trend only: series names, the client first. */
          series?: string[];
          points?: Array<{ _key: string; label: string; value: number; compare?: number[] }>;
        }>;
      }>;
      closing?: string;
    }
  | {
      _key: string;
      _type: 'designSliderSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      /** Public case-study slugs, in slide order. */
      slugs: string[];
      /** The design-samples Figma file, shown as a button under the slider. */
      figmaUrl?: string;
    }
  | {
      _key: string;
      _type: 'forecastSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      shareOfVoice: ProposalSlider;
      impressions: ProposalSlider;
      conversion: ProposalSlider;
      assumptions: ProposalForecastAssumptions;
      todayLine?: string;
      note?: string;
    }
  | {
      _key: string;
      _type: 'tracksSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      tracks?: Array<{ _key: string; label: string; items?: Array<{ _key: string; count?: string; text: string }> }>;
    }
  | {
      _key: string;
      _type: 'gateSection';
      heading?: string;
      body: string;
      items?: string[];
    }
  | {
      _key: string;
      _type: 'monthsSection';
      heading?: string;
      band?: ProposalBand;
      intro?: string;
      months?: Array<{ _key: string; label: string; title: string; items?: string[]; proves?: string }>;
      note?: string;
    };

export type StrategyTopic = 'keywords' | 'questions' | 'competitors' | 'content' | 'offsite';

/**
 * The Strategy tab (3 Nov 2026): a full strategy for this lead, beside the
 * standard proposal rather than inside it. Blocks render in order; a block
 * with a `topic` from the house five also prints how we decide that topic.
 */
export interface ProposalStrategyBlock {
  _key: string;
  /** table: columns and rows. list: lead and text pairs. steps: a roadmap. */
  kind: 'table' | 'list' | 'steps';
  topic?: StrategyTopic;
  heading: string;
  intro?: string;
  columns?: string[];
  /** A row's tone: 'skip' draws it muted, for the things we chose not to do. */
  rows?: Array<{ _key: string; cells: string[]; tone?: 'skip' }>;
  items?: Array<{ _key: string; lead: string; text: string }>;
  steps?: Array<{ _key: string; label: string; title: string; items?: string[] }>;
  note?: string;
}

export interface ProposalStrategy {
  heading?: string;
  summary?: string;
  /** Where the numbers came from and when, one line. */
  source?: string;
  /** The "Preliminary" note under the heading: what this rests on and what changes after kickoff. */
  caveat?: string;
  bets?: Array<{ _key: string; title: string; text: string }>;
  blocks?: ProposalStrategyBlock[];
  quickWins?: string[];
  longBets?: string[];
}

/**
 * The Technical audit tab (4 Nov 2026): what a crawl, Google's speed test
 * and Ahrefs found on the lead's site, in its own tab beside the strategy.
 * Leads compare agencies on how deep the audit goes (Kelsey at SAVVI, 3 Nov),
 * so it carries counts, page lists and the fix order, not a summary.
 */
export interface ProposalAudit {
  heading?: string;
  summary?: string;
  source?: string;
  /** The scorecard: one number per check, toned like the /a/ audit's tiles. */
  stats?: AuditScoreTile[];
  blocks?: ProposalStrategyBlock[];
}

export interface ProposalRailClip {
  _key: string;
  videoUrl?: string;
  posterUrl?: string;
  label?: string;
  orientation?: 'landscape' | 'portrait';
  name?: string;
  duration?: string;
}

export interface ProposalRailQuote {
  _key: string;
  text: string;
  author?: string;
  company?: string;
  platform?: ReviewPlatformName;
}

export interface ProposalClipStrip {
  heading?: string;
  clips?: ProposalRailClip[];
}

export interface ProposalProofRail {
  heading?: string;
  platforms?: ProposalReviewPlatform[];
  quotesHeading?: string;
  quotes?: ProposalRailQuote[];
}

export interface Proposal {
  title: string;
  clientName: string;
  preparedFor?: string[];
  token: string;
  validUntil: string;
  status: ProposalStatus;
  heroSummary?: PortableTextBlock[];
  heroQuote?: string;
  heroQuoteBy?: string;
  priceLine?: string;
  /** 'cards' opts a proposal into the card layout (2026-09-23); absent = classic. */
  design?: 'classic' | 'cards';
  /** Cards only: opens on a LoudFace tab that sells us first; the deck's tab takes the client's name (9 Nov 2026). */
  pitch?: boolean;
  /** With a pitch: the deck tab comes first, labelled Proposal, and opens by default; the LoudFace tab is second. */
  proposalFirst?: boolean;
  /** Plural word this client counts instead of leads, e.g. "downloads". Empty means leads. */
  outcomeNoun?: string;
  /** Drops the reviews step and the "Reviews and listings" label; for clients where review sites do not apply. */
  hideReviews?: boolean;
  /** Cards hero only: replaces the house pair of promises under the price. */
  promises?: string[];
  clipStrip?: ProposalClipStrip;
  proofRail?: ProposalProofRail;
  sections?: ProposalSection[];
  /** Cards only: when present, the deck gets a Proposal tab and a Strategy tab. */
  strategy?: ProposalStrategy;
  /** Cards only: adds a Technical audit tab. */
  audit?: ProposalAudit;
  contactEmail?: string;
  /** The reader's own email. Used only to identify them in analytics. */
  readerEmail?: string;
}

/* ── Queries ──────────────────────────────────────────────────────────── */

/**
 * Deliberately minimal. This is the ONLY query that runs before the access
 * code is accepted, and it returns no readable content — no client name, no
 * price, no sections. Nothing here can end up in the locked page's HTML.
 */
const GATE_QUERY = `*[_type == "proposal" && token == $token][0]{
  token, accessCode, validUntil, status
}`;

/** Runs only after the cookie has been verified. */
const CONTENT_QUERY = `*[_type == "proposal" && token == $token][0]{
  title, clientName, preparedFor, token, validUntil, status,
  heroSummary, heroQuote, heroQuoteBy, priceLine, design, pitch, proposalFirst, outcomeNoun, hideReviews, promises, contactEmail, readerEmail,
  clipStrip{ heading, clips[]{ _key, videoUrl, posterUrl, label, orientation, name, duration } },
  proofRail{
    heading, quotesHeading,
    platforms[]{ _key, platform, rating, reviewCount, note, url },
    quotes[]{ _key, text, author, company, platform }
  },
  sections[]{
    ...,
    rows[]{ _key, cells },
    tiers[]{ _key, name, price, wasPrice, cadence, description, recommended },
    commitments[]{ _key, label, months, discountPct },
    upfrontDiscountPct,
    items[]{ _key, label, body, lead, text, kind },
    illustrativeExample{
      label, goal, outcome, returnLabel,
      workstreams[]{ _key, label, body }
    },
    metrics[]{ _key, value, label, source },
    slugs,
    questions[]{ _key, question, short, vendors[]{ _key, name, share } },
    stats[]{ _key, value, label, lead },
    gap[]{ _key, pageType, citations, coverage, tone },
    shareOfVoice, impressions, conversion, assumptions,
    tracks[]{ _key, label, items[]{ _key, count, text } },
    gate,
    showWeek,
    band,
    months[]{ _key, label, title, items, proves }
  },
  strategy{
    heading, summary, source, caveat, quickWins, longBets,
    bets[]{ _key, title, text },
    blocks[]{
      _key, kind, topic, heading, intro, columns, note,
      rows[]{ _key, cells, tone },
      items[]{ _key, lead, text },
      steps[]{ _key, label, title, items }
    }
  },
  audit{
    heading, summary, source,
    stats[]{ _key, value, label, tone },
    blocks[]{
      _key, kind, topic, heading, intro, columns, note,
      rows[]{ _key, cells, tone },
      items[]{ _key, lead, text },
      steps[]{ _key, label, title, items }
    }
  }
}`;

async function query<T>(groq: string, token: string): Promise<T | null> {
  const client = getProposalsClient();
  if (!client) {
    console.error(
      '[proposals] SANITY_PROPOSALS_TOKEN or NEXT_PUBLIC_SANITY_PROJECT_ID is not set — every /p/ URL will 404.'
    );
    return null;
  }

  const params: Record<string, unknown> = { token };
  try {
    return ((await client.fetch(groq, params)) as T) ?? null;
  } catch (error) {
    console.error('[proposals] Content Lake read failed:', error);
    return null;
  }
}

/** Access facts only. Safe to call before the gate is passed. */
export function fetchProposalGate(token: string): Promise<ProposalGate | null> {
  return query<ProposalGate>(GATE_QUERY, token);
}

const META_QUERY = `*[_type == "proposal" && token == $token][0]{
  clientName, preparedFor, readerEmail
}`;

/** Reader identity fields only. NEVER call this before verifying the access cookie. */
export function fetchProposalMeta(token: string): Promise<PrivateDocMetadata | null> {
  return query<PrivateDocMetadata>(META_QUERY, token);
}

/** The readable proposal. NEVER call this before verifying the access cookie. */
export function fetchProposalContent(token: string): Promise<Proposal | null> {
  return query<Proposal>(CONTENT_QUERY, token);
}

/* ── Audits ───────────────────────────────────────────────────────────────
   Same dataset, same gate rules, same reason for both: an audit names a
   prospect's weaknesses in writing. `/a/<token>` is read exactly like
   `/p/<token>` — gate facts first, content strictly after the cookie
   verifies. Not to be confused with /audit/<id>, the automated lead-magnet
   deck, which is public and lives in src/lib/audit/. */

export interface AuditScoreTile {
  _key: string;
  value: string;
  label: string;
  tone?: 'bad' | 'good' | 'neutral';
}

export interface AuditTableRow {
  _key: string;
  cells: string[];
  highlight?: boolean;
}

export interface AuditBar {
  _key: string;
  label: string;
  value: string;
  fraction: number;
  self?: boolean;
}

export interface AuditMove {
  _key: string;
  title: string;
  body: string;
  meta?: string;
}

export interface AuditMethodRow {
  _key: string;
  measurement: string;
  source: string;
  pulled: string;
}

export type AuditSection =
  | { _type: 'auditVerdictSection'; _key: string; heading?: string; band?: ProposalBand;
      leftValue: string; leftLabel?: string; leftSource?: string;
      rightValue: string; rightLabel?: string; rightSource?: string; connector?: string }
  | { _type: 'auditScorecardSection'; _key: string; heading?: string; band?: ProposalBand; tiles?: AuditScoreTile[] }
  | { _type: 'richTextSection'; _key: string; heading?: string; band?: ProposalBand; body?: PortableTextBlock[] }
  | { _type: 'auditTableSection'; _key: string; heading?: string; band?: ProposalBand; intro?: string;
      columns?: string[]; numericColumns?: number[]; pillColumns?: number[];
      rows?: AuditTableRow[]; note?: string }
  | { _type: 'auditBarsSection'; _key: string; heading?: string; band?: ProposalBand; intro?: string;
      bars?: AuditBar[]; note?: string }
  | { _type: 'auditFindingSection'; _key: string; tag: string; body?: PortableTextBlock[]; tone?: 'alert' | 'ok' }
  | { _type: 'auditQuoteSection'; _key: string; heading?: string; band?: ProposalBand;
      attribution: string; quote: string; note?: string }
  | { _type: 'auditPlanSection'; _key: string; heading?: string; band?: ProposalBand; intro?: string; moves?: AuditMove[] }
  | { _type: 'auditMethodSection'; _key: string; heading?: string; rows?: AuditMethodRow[]; note?: string };

export interface AuditGate {
  token: string;
  accessCode: string;
  validUntil: string;
  status: ProposalStatus;
}

export interface Audit {
  title: string;
  clientName: string;
  preparedFor?: string[];
  token: string;
  validUntil: string;
  status: ProposalStatus;
  eyebrow?: string;
  headline: string;
  standfirst?: PortableTextBlock[];
  subject?: string;
  measuredOn?: string;
  sections?: AuditSection[];
  contactEmail?: string;
  /** The reader's own email. Used only to identify them in analytics. */
  readerEmail?: string;
}

const AUDIT_GATE_QUERY = `*[_type == "audit" && token == $token][0]{
  token, accessCode, validUntil, status
}`;

/** Runs only after the cookie has been verified. */
const AUDIT_CONTENT_QUERY = `*[_type == "audit" && token == $token][0]{
  title, clientName, preparedFor, token, validUntil, status,
  eyebrow, headline, standfirst, subject, measuredOn, contactEmail, readerEmail,
  sections[]{
    ...,
    tiles[]{ _key, value, label, tone },
    rows[]{ _key, cells, highlight, measurement, source, pulled },
    bars[]{ _key, label, value, fraction, self },
    moves[]{ _key, title, body, meta },
    columns, numericColumns, pillColumns, band
  }
}`;

const AUDIT_META_QUERY = `*[_type == "audit" && token == $token][0]{
  clientName, preparedFor, readerEmail
}`;

/** Access facts only. Safe to call before the gate is passed. */
export function fetchAuditGate(token: string): Promise<AuditGate | null> {
  return query<AuditGate>(AUDIT_GATE_QUERY, token);
}

/** Reader identity fields only. NEVER call this before verifying the access cookie. */
export function fetchAuditMeta(token: string): Promise<PrivateDocMetadata | null> {
  return query<PrivateDocMetadata>(AUDIT_META_QUERY, token);
}

/** The readable audit. NEVER call this before verifying the access cookie. */
export function fetchAuditContent(token: string): Promise<Audit | null> {
  return query<Audit>(AUDIT_CONTENT_QUERY, token);
}
