import 'server-only';
import { cache } from 'react';
import { cmsTypeTag } from '@/lib/cms-data';
import { withRetry } from '@/lib/cms-retry';
import { clicksPerWeek } from './weeks';
import { cachedReadClient } from '@/lib/sanity.client';

/**
 * Homepage v11 data: the published case-study instruments and headline results, read live from Sanity so every
 * chart on the page is the same series the case study shows and every number is the figure the case study prints.
 * Series are shaped here (rolling means, weekly sums) and nowhere else; components only draw.
 *
 * Numbers are never typed into a content file. A tile names its proof (`PROOF` below: a case study and one of its
 * result slots) and prints `proof[key].value`; the words around it say what is measured, and the result's own
 * title says the window. A case-study refresh therefore updates every tile that quotes it.
 */

export interface Series {
  dates: string[];
  values: number[];
  /** ISO day LoudFace started; the pin sits here. */
  start: string;
  bars?: boolean;
  /** Index of the point the end annotation sits on (defaults to the last point). */
  peak?: number;
  /** `false` draws no "LoudFace starts" pin: the work began before the first reading and its day is not recorded (Toku). */
  pin?: false;
}

interface Instruments {
  engagementStart?: string;
  topicClimb?: { points: { week: string; value: number }[] };
  indexedTrend?: { points: { date?: string; impressions: number; clicks: number }[] };
  leadGrowth?: { points: { week: string; value: number }[] };
  clickGrowth?: { points: { week: string; value: number }[] };
  publishedResult?: { rows: { _key: string; value: string; unit: string }[] };
}

const SLUGS = {
  lf: 'loudface-aeo-case-study',
  genie: 'genie-teacher-organic-growth',
  delshad: 'delshad-legal-content-engine',
  tm: 'trademomentum-niche-aeo-organic-growth',
  stealth: 'stealth-fintech-ai-visibility',
  health: 'anonymous-health-tech-organic-growth',
  toku: 'toku-ai-cited-pipeline',
  pond: 'pond-ai',
  hayes: 'hayes-media-organic-leads',
  transalis: 'transalis-ai-visibility',
  stockDonator: 'stock-donator-organic-growth',
  dimer: 'dimer-health',
  ceipal: 'ceipal-wp-to-wf-migration',
  brandfirm: 'brandfirm',
  codeop: 'codeop',
  outbound: 'outbound-specialist',
} as const;

type Key = keyof typeof SLUGS;

/** Each published figure a tile can print: the case study and the result slot (1–3) that holds it, or `['row', key]`
 *  for one of the study's further published figures (`instruments.publishedResult.rows`, value + unit). */
const PROOF = {
  lf: ['lf', 1],
  genie: ['genie', 1],
  genieClicks: ['genie', 2],
  health: ['health', 1],
  delshad: ['delshad', 3],
  delshadClicks: ['delshad', 1],
  tm: ['tm', 1],
  stealth: ['stealth', 1],
  genieLeads: ['genie', 3],
  toku: ['toku', 1],
  pond: ['pond', 1],
  hayes: ['hayes', 1],
  // /apply's proof row (2026-10-31): non-branded Google searches that show Hayes Media (result 2; 15.1× in eight weeks on 8 Nov)
  hayesSearches: ['hayes', 2],
  transalis: ['transalis', 1],
  stockDonator: ['stockDonator', 1],
  dimer: ['dimer', 1],
  ceipal: ['ceipal', 2],
  brandfirm: ['brandfirm', 1],
  codeop: ['codeop', 1],
  codeopImpressions: ['codeop', 2],
  outbound: ['outbound', 1],
  tokuPosition: ['toku', 2],
  // /apply/saas's proof row (2026-11-02): Genie Teacher's AI visibility and share of voice, as its case study publishes them
  genieAiVisibility: ['genie', 'row', 'r-0'],
  genieShare: ['genie', 'row', 'r-1'],
  tokuAio: ['toku', 'row', 'aio'],
  tokuAioShare: ['toku', 'row', 'aio-share'],
  tokuImpressions: ['toku', 'row', 'impressions'],
  tokuAioDeel: ['toku', 'row', 'aio-deel'],
  tokuAioRemote: ['toku', 'row', 'aio-remote'],
  tokuEngineAio: ['toku', 'row', 'engine-aio'],
  tokuEngineChatgpt: ['toku', 'row', 'engine-chatgpt'],
  tokuEnginePerplexity: ['toku', 'row', 'engine-perplexity'],
  tokuCorePosition: ['toku', 'row', 'core-position'],
  delshadRank: ['delshad', 'row', 'r-1'],
} as const satisfies Record<string, readonly [Key, 1 | 2 | 3] | readonly [Key, 'row', string]>;

export type ProofKey = keyof typeof PROOF;
/** A case study's published figure: the number as the study prints it, and the result's title (what and when). */
export interface Proof {
  value: string;
  title: string;
}

const QUERY = `*[_type == "caseStudy" && slug.current in $slugs]{
  "slug": slug.current,
  result1Number, result1Title, result2Number, result2Title, result3Number, result3Title,
  "instruments": instruments{
    engagementStart,
    topicClimb{ points[]{ week, value } },
    indexedTrend{ points[]{ date, impressions, clicks } },
    leadGrowth{ points[]{ week, value } },
    clickGrowth{ points[]{ week, value } },
    publishedResult{ rows[]{ _key, value, unit } }
  }
}`;

function rolling(values: number[], n: number): number[] {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - n + 1), i + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
}

export interface HomeV11Data {
  /** Each client's hockey stick: the published series with the steepest late climb that still ends at its high
   *  (scored 2026-10-09; Delshad's clean clicks, TradeMomentum's weekly clicks, Genie's impressions and clicks). */
  hero: Record<'lf' | 'genie' | 'delshad' | 'tm' | 'stealth' | 'genieClicks', Series> & { health?: Series; toku?: Series; pond?: Series; hayes?: Series; transalis?: Series; stockDonator?: Series };
  /** Weekly enquiries indexed to their baseline weeks: the homepage "Measured in leads" section and leads tiles. */
  leads: Record<'delshad' | 'genie', Series>;
  results: Record<'genie' | 'lf', Series>;
  bentoGenie: Series;
  /** Genie Teacher's Google clicks a week, indexed to the week the work began, through the best week: the series its
   *  case page draws as "Google clicks per week" (case-v11/series.ts). /apply/booked shows it (2026-11-01). */
  genieWeekly?: Series;
  /** Every figure a tile prints, from the case studies' result fields. A key is absent when its study's field is empty. */
  proof: Partial<Record<ProofKey, Proof>>;
}

type Row = { slug: string; instruments?: Instruments } & Partial<Record<`result${1 | 2 | 3}${'Number' | 'Title'}`, string | null>>;

// Cached like every cms-data read: the case study tag the revalidate webhook purges, and cms-data's one-day timer as
// the fallback. Uncached, this read reached api.sanity.io on every page view of every page that draws these charts
// (found by the launch review, 2026-09-26; the project was locked out for exceeding its Sanity quota in July).
// A failed read throws (after one retry with its own request tag, as cms-data's reads do): every number on these tiles
// lives here now, so a swallowed outage would serve pages with blank figures (CLAUDE.md, "never silently swallow").
export const getHomeV11Data = cache(async (): Promise<HomeV11Data | null> => {
  const rows = await withRetry((retry) =>
    cachedReadClient.fetch<Row[]>(QUERY, { slugs: Object.values(SLUGS) }, { next: { revalidate: 86400, tags: [cmsTypeTag('caseStudy')] }, ...retry }),
  );
  const row = (k: Key) => rows.find((r) => r.slug === SLUGS[k]);
  const ins = (k: Key) => row(k)?.instruments ?? {};
  const lf = ins('lf'), genie = ins('genie'), delshad = ins('delshad'), tm = ins('tm'), stealth = ins('stealth'), health = ins('health');
  if (!lf.topicClimb || !genie.indexedTrend || !tm.indexedTrend || !delshad.clickGrowth) return null;

  // An emptied result field blanks only the tiles that quote it, and says which one in the logs.
  const proof: Partial<Record<ProofKey, Proof>> = {};
  for (const [k, src] of Object.entries(PROOF) as [ProofKey, (typeof PROOF)[ProofKey]][]) {
    const r = row(src[0]);
    const published = src[1] === 'row' ? r?.instruments?.publishedResult?.rows.find((x) => x._key === src[2]) : undefined;
    const value = src[1] === 'row' ? published?.value : r?.[`result${src[1]}Number`];
    const title = src[1] === 'row' ? published?.unit : r?.[`result${src[1]}Title`];
    if (!value || !title) {
      console.error(`[home-v11] ${SLUGS[src[0]]} has no ${src[1] === 'row' ? `published row "${src[2]}"` : `result${src[1]}Number/Title`} for the "${k}" tile`);
      continue;
    }
    proof[k] = { value, title };
  }

  const lfDates = lf.topicClimb.points.map((p) => p.week);
  const lfVals = lf.topicClimb.points.map((p) => p.value * 100);
  const gTrend = genie.indexedTrend.points.filter((p) => p.date);
  const tTrend = tm.indexedTrend.points.filter((p) => p.date);
  // Weekly clicks indexed to the week the engagement began, through the highest week: the study's clicks-per-week headline
  const tmWeekly = clicksPerWeek(tTrend, tm.engagementStart ?? '2025-09-07');
  if (!tmWeekly) return null;
  const dClicks = delshad.clickGrowth.points;
  const stealthPts = stealth.topicClimb?.points ?? [];
  const stealthRolled = rolling(stealthPts.map((p) => p.value * 100), 5);
  const hTrend = health.indexedTrend?.points.filter((p) => p.date) ?? [];
  const tokuTrend = ins('toku').indexedTrend?.points.filter((p) => p.date) ?? [];
  const pond = ins('pond');
  const pondTrend = pond.indexedTrend?.points.filter((p) => p.date) ?? [];
  const hayes = ins('hayes');
  const hayesTrend = hayes.indexedTrend?.points.filter((p) => p.date) ?? [];
  const transalis = ins('transalis');
  const transalisPts = transalis.topicClimb?.points ?? [];
  const stockDonator = ins('stockDonator');
  const sdTrend = stockDonator.indexedTrend?.points.filter((p) => p.date) ?? [];

  const genieWeekly = clicksPerWeek(gTrend, genie.engagementStart ?? '2026-07-05');
  const genieImpressions: Series = {
    dates: gTrend.map((p) => p.date as string),
    values: rolling(gTrend.map((p) => p.impressions), 5),
    start: genie.engagementStart ?? '2026-07-05',
  };

  return {
    hero: {
      lf: { dates: lfDates, values: rolling(lfVals, 7), start: lfDates[0] },
      genie: genieImpressions,
      // Google clicks a week outside the celebrity-case pages, indexed to the week of 7 June: the study's 14.8×
      delshad: { dates: dClicks.map((p) => p.week), values: dClicks.map((p) => p.value), start: delshad.engagementStart ?? '2026-06-04' },
      tm: { dates: tmWeekly.dates, values: tmWeekly.values, start: tm.engagementStart ?? '2025-09-07' },
      stealth: { dates: stealthPts.map((p) => p.week), values: stealthRolled, start: '2026-06-15' },
      // the anonymous health-tech study (2026-09-27): Google impressions a day, indexed to its December = 100
      health: hTrend.length ? {
        dates: hTrend.map((p) => p.date as string),
        values: rolling(hTrend.map((p) => p.impressions), 7),
        start: health.engagementStart ?? '2026-01-06',
      } : undefined,
      // Google clicks a day, seven-day mean, indexed to the average May day: the last point is the study's 35×
      // Toku: monthly Google impressions over the core engagement window, indexed to September 2025 (its study's chart);
      // the program began well before it, on a day not recorded, so no start pin
      toku: tokuTrend.length ? { dates: tokuTrend.map((p) => p.date as string), values: tokuTrend.map((p) => p.impressions), start: tokuTrend[0].date as string, pin: false } : undefined,
      // Genie clicks (2026-11-05): the study's own weekly series when it publishes one, so the line reaches the week its
      // clicks card is measured on; the daily points stop where the impressions line peaks
      genieClicks: genie.clickGrowth?.points.length
        ? { dates: genie.clickGrowth.points.map((p) => p.week), values: genie.clickGrowth.points.map((p) => p.value), start: genie.engagementStart ?? '2026-07-05' }
        : { dates: gTrend.map((p) => p.date as string), values: rolling(gTrend.map((p) => p.clicks), 7), start: genie.engagementStart ?? '2026-07-05' },
      // Pond (2026-10-18): Google impressions a day from searches without its name, seven-day mean, indexed to the week
      // the first new page went live (7 to 13 Sep = 100); the last point is the study's 12×
      pond: pondTrend.length ? { dates: pondTrend.map((p) => p.date as string), values: rolling(pondTrend.map((p) => p.impressions), 7), start: pond.engagementStart ?? '2026-08-21' } : undefined,
      // Hayes Media (2026-10-29): the tile prints the study's first-month revenue (result 1) over its Google
      // impressions a day, seven-day mean, indexed to the program's first week; the caption names both
      // Transalis (2026-10-30): daily AI visibility on the same 73 Peec prompts, seven-day mean; the last point is the
      // study's 16.5% (24–30 Oct). Tracking began 28 Jul, so the 9 Jun start pin sits on the left edge.
      transalis: transalisPts.length ? {
        dates: transalisPts.map((p) => p.week),
        values: rolling(transalisPts.map((p) => p.value * 100), 7),
        start: transalis.engagementStart ?? '2026-06-09',
      } : undefined,
      hayes: hayesTrend.length ? { dates: hayesTrend.map((p) => p.date as string), values: rolling(hayesTrend.map((p) => p.impressions), 7), start: hayes.engagementStart ?? '2026-09-04' } : undefined,
      // Stock Donator (2026-12-17): prints non-branded page-one rankings (result 1, 5.5×) over daily Google impressions
      // (seven-day mean, indexed to October 2026 = 100, 20 European countries left out); caption names both.
      stockDonator: sdTrend.length ? { dates: sdTrend.map((p) => p.date as string), values: rolling(sdTrend.map((p) => p.impressions), 7), start: stockDonator.engagementStart ?? '2026-11-02' } : undefined,
    },
    leads: {
      delshad: { dates: (delshad.leadGrowth?.points ?? []).map((p) => p.week), values: (delshad.leadGrowth?.points ?? []).map((p) => p.value), start: delshad.engagementStart ?? '2026-06-04', bars: true },
      genie: { dates: (genie.leadGrowth?.points ?? []).map((p) => p.week), values: (genie.leadGrowth?.points ?? []).map((p) => p.value), start: genie.engagementStart ?? '2026-07-05', bars: true },
    },
    results: {
      genie: { dates: gTrend.map((p) => p.date as string), values: rolling(gTrend.map((p) => p.impressions), 5), start: genie.engagementStart ?? '2026-07-05' },
      lf: { dates: lfDates, values: rolling(lfVals, 5), start: lfDates[0] },
    },
    bentoGenie: genieImpressions,
    genieWeekly: genieWeekly ? { dates: genieWeekly.dates, values: genieWeekly.values, start: genie.engagementStart ?? '2026-07-05' } : undefined,
    proof,
  };
});
