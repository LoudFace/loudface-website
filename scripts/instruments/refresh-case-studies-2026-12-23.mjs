/**
 * Refresh three LoudFace case studies (23 Dec 2026, approved by Arnel).
 *
 *   1. Stock Donator  - page-one searches 5.5× → 6.2× (15–21 Dec), citations 55.9% → 64.7%, accounts 2.6× → 4.2×.
 *   2. Transalis      - AI visibility 29.5% → 33.0% (16–22 Dec), 4th → 3rd of ten. Page-one 4.8× stays dated to
 *                       15 Dec, with the later 4.3× printed beside it. Also corrects the claim that no other
 *                       provider grew faster than 1.5×: Comarch did, from 2.7%.
 *   3. TradeMomentum  - leads with Google. The 49.2% "trading communities" highlight and its chart are gone, and the
 *                       September AI readings are worded as September readings.
 *
 * Search Console: final data to 21 Dec 2026, 20 European countries left out (the same 20 that reproduce the published
 * Stock Donator chart on all 76 days). Peec AI: to 22 Dec 2026 on the same fixed panels as the 17 Dec refresh.
 *
 * The 20 countries (Search Console codes), found by matching the published chart: esp pol fra ita deu nld bel cze grc
 * prt rou aut che swe dnk nor irl hun fin rus. Non-branded = no brand name, no "site:", no "<", ten words or fewer.
 * Fixed Peec panels: non-branded prompts created on or before 2026-11-02 (Stock Donator, 45) and 2026-07-30 (Transalis, 44).
 *
 *   op run --env-file=... -- node scripts/instruments/refresh-case-studies-2026-12-23.mjs \
 *     --gsc <gq.json> --peec <peec.json> [--write]
 */
import { createClient } from '@sanity/client';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const arg = (k) => {
  const i = args.indexOf(k);
  const v = i >= 0 ? args[i + 1] : null;
  if (!v || v.startsWith('--')) throw new Error(`${k} <file> is required`);
  return v;
};
const gsc = JSON.parse(readFileSync(arg('--gsc'), 'utf8'));
const peec = JSON.parse(readFileSync(arg('--peec'), 'utf8'));
const token = process.env.SANITY_API_TOKEN;
if (!token) throw new Error('SANITY_API_TOKEN missing');
const client = createClient({ projectId: 'xjjjqhgt', dataset: 'production', apiVersion: '2025-03-29', token, useCdn: false });

const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const eq = (label, got, want, dp = 1) => {
  if (got.toFixed(dp) !== want) throw new Error(`${label}: data says ${got.toFixed(dp)}, copy says ${want}`);
};
const swap = (text, pairs, label) => {
  let out = text;
  for (const [from, to] of pairs) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`${label}: expected 1 match, found ${n} for "${from.slice(0, 100)}"`);
    out = out.replace(from, () => to);
  }
  return out;
};
/** Swap everything from `from` up to (not including) `until`. */
const swapBlock = (text, from, until, to, label) => {
  const a = text.indexOf(from);
  const b = text.indexOf(until, a);
  if (a < 0 || b < 0 || text.indexOf(from, a + 1) >= 0) throw new Error(`${label}: block "${from.slice(0, 60)}" not found once`);
  return text.slice(0, a) + to + text.slice(b);
};
const trendHolds = (values, n, label) => {
  const roll = values.map((_, i) => {
    const w = values.slice(Math.max(0, i - n + 1), i + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
  if (roll.at(-1) < 0.8 * Math.max(...roll)) throw new Error(`${label}: chart does not end near its high`);
};
async function loadReviewed(id, rev) {
  const doc = await client.getDocument(id);
  if (doc?._rev !== rev) throw new Error(`${id}: rev ${doc?._rev} !== expected ${rev}`);
  if (await client.getDocument(`drafts.${id}`)) throw new Error(`${id}: unpublished draft exists`);
  return doc;
}
// rows are [key, impressions, clicks, position]
const nonBrand = (rows, brand) => {
  const q = rows.filter(([t]) => !brand.test(t) && !t.includes('site:') && !t.includes('<') && t.split(/\s+/).length <= 10);
  return { p1: q.filter((r) => r[3] <= 10).length, p3: q.filter((r) => r[3] <= 3).length, n: q.length, imp: q.reduce((t, r) => t + r[1], 0) };
};
const byDay = (rows) => Object.fromEntries(rows.map(([d, imp, clk, pos]) => [d, { imp, clk, pos }]));
const month = (days, m, k) => {
  const x = Object.entries(days).filter(([d]) => d.startsWith(m));
  return x.reduce((t, [, v]) => t + v[k], 0) / x.length;
};
const week = (days, end, k) => Array.from({ length: 7 }, (_, i) => days[plus(end, -i)][k]).reduce((a, b) => a + b, 0) / 7;
const extendDaily = (points, daily) => {
  const last = points.at(-1).week;
  if (last !== '2026-12-16') throw new Error(`AI chart ends ${last}, expected 2026-12-16`);
  return [...points, ...Object.keys(daily).filter((d) => d > last).sort().map((d, i) => ({ _key: `d-${points.length + i}`, week: d, value: daily[d] }))];
};

const patches = [];

/* ── 1. STOCK DONATOR ──────────────────────────────────────────────── */
{
  const id = 'caseStudy-stock-donator-organic-growth';
  const doc = await loadReviewed(id, 'foMWfgURk6jwYOIkAxZbAz');
  const L = 'Stock Donator';
  const brand = /stock ?donator/i;
  const w = Object.fromEntries(['pre', 'wk1', 'sep', 'old', 'new', 'ynew'].map((k) => [k, nonBrand(gsc[`sd.${k}`], brand)]));
  eq(`${L} method check, published 5.5×`, w.old.p1 / w.pre.p1, '5.5');
  for (const [k, pre, yoy] of [['p1', '6.2', '4.5'], ['p3', '7.2', '2.5'], ['n', '4.4', '3.1'], ['imp', '3.6', '2.3']]) {
    eq(`${L} ${k} vs pre`, w.new[k] / w.pre[k], pre);
    eq(`${L} ${k} YoY`, w.new[k] / w.ynew[k], yoy);
  }
  eq(`${L} p1 vs Sep`, w.new.p1 / w.sep.p1, '6.0');
  eq(`${L} p1 vs launch week`, w.new.p1 / w.wk1.p1, '6.5');
  eq(`${L} p3 vs launch week`, w.new.p3 / w.wk1.p3, '9.8');
  const days = byDay(gsc['sdd.now']);
  const all = byDay(gsc['sdc.now']);
  const octImp = month(days, '2026-10', 'imp');
  const octClk = month(all, '2026-10', 'clk');
  eq(`${L} imp vs Oct`, week(days, '2026-12-21', 'imp') / octImp, '3.6');
  eq(`${L} imp vs pre`, week(days, '2026-12-21', 'imp') / week(days, '2026-11-01', 'imp'), '3.9');
  eq(`${L} imp YoY`, week(days, '2026-12-21', 'imp') / week(byDay(gsc['sdd.y']), '2025-12-21', 'imp'), '2.0');
  eq(`${L} imp peak day`, days['2026-12-21'].imp / octImp, '5.4');
  eq(`${L} clicks vs pre`, week(all, '2026-12-21', 'clk') / week(all, '2026-11-01', 'clk'), '3.3');
  eq(`${L} clicks vs Oct`, week(all, '2026-12-21', 'clk') / octClk, '2.5');

  const google = [...doc.instruments.indexedTrend.points];
  if (google.at(-1).date !== '2026-12-15') throw new Error(`${L}: Google chart ends ${google.at(-1).date}`);
  for (const p of google) {
    if (Math.abs(p.impressions - (days[p.date].imp / octImp) * 100) > 1) throw new Error(`${L}: ${p.date} no longer reproduces`);
  }
  for (let d = '2026-12-16'; d <= '2026-12-21'; d = plus(d, 1)) {
    google.push({ _key: `d-${google.length}`, date: d, month: 'Dec', impressions: Math.round((days[d].imp / octImp) * 100), clicks: Math.round((all[d].clk / octClk) * 100) });
  }
  trendHolds(google.map((p) => p.impressions), 7, `${L} Google`);

  const s = peec.signups;
  const base = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].reduce((t, k) => t + s[k], 0) / 4;
  eq(`${L} accounts, published 2.6×`, s['2026-12-07'] / base, '2.6');
  eq(`${L} accounts`, s['2026-12-14'] / base, '4.2');
  const accounts = [...doc.instruments.leadGrowth.points, { _key: 'lg-2026-12-14', week: '2026-12-14', value: Math.round((s['2026-12-14'] / base) * 100) }];

  const ai = extendDaily(doc.instruments.topicClimb.points, peec.stock.daily);
  trendHolds(ai.map((p) => p.value), 5, `${L} AI`);

  let body = swap(doc.mainBody, [
    ['In six weeks after launching its rebuilt site on 2 November 2026, Stock Donator grew non-branded Google searches ranking on page one by 5.5× compared with the week before launch (26 October to 1 November) and 4.0× year-over-year', 'In seven weeks after launching its rebuilt site on 2 November 2026, Stock Donator grew non-branded Google searches ranking on page one by 6.2× compared with the week before launch (26 October to 1 November) and 4.5× year-over-year'],
    ["Non-branded searches in Google's top three climbed 5.1×, and site-wide daily impressions reached 3.3× October's daily average (peaking at 4.8× on 14 December).", "Non-branded searches in Google's top three climbed 7.2×, and site-wide daily impressions reached 3.6× October's daily average (peaking at 5.4× on 21 December)."],
    ['rose from 43.8% to 55.9% of answers on the same 45 non-branded prompts (2–8 November to 10–16 December 2026, Peec AI)', 'rose from 43.8% to 64.7% of answers on the same 45 non-branded prompts (2–8 November to 16–22 December 2026, Peec AI)'],
    ['reached 2.6× the November baseline in the complete week of 7 December and 3.7× over 10–16 December (PostHog).', 'reached 4.2× the November baseline in the complete week of 14 December (PostHog).'],
    ['Six weeks after moving onto a fast new architecture', 'Seven weeks after moving onto a fast new architecture'],
    ['Google page-one rankings climbed 5.5× in six weeks (4.0× year-over-year)', 'Google page-one rankings climbed 6.2× in seven weeks (4.5× year-over-year)'],
    ['one year earlier (9 to 15 December 2025)', 'one year earlier (15 to 21 December 2025)'],
    ['Non-branded Google Search metric (9–15 Dec 2026)', 'Non-branded Google Search metric (15–21 Dec 2026)'],
    ['page one (top 10)</strong></td><td><strong>5.5×</strong></td><td><strong>4.0×</strong>', 'page one (top 10)</strong></td><td><strong>6.2×</strong></td><td><strong>4.5×</strong>'],
    ["top three</strong></td><td><strong>5.1×</strong></td><td><strong>2.0×</strong>", "top three</strong></td><td><strong>7.2×</strong></td><td><strong>2.5×</strong>"],
    ['showing Stock Donator</strong></td><td><strong>4.0×</strong></td><td><strong>2.8×</strong>', 'showing Stock Donator</strong></td><td><strong>4.4×</strong></td><td><strong>3.1×</strong>'],
    ['Google impressions</strong></td><td><strong>4.3×</strong></td><td><strong>2.7×</strong>', 'Google impressions</strong></td><td><strong>3.6×</strong></td><td><strong>2.3×</strong>'],
    ['page one for 4.0× as many non-branded searches as it did in the exact same week of December 2025, and 5.3× as many as in the September week work began (5.7× launch week)', 'page one for 4.5× as many non-branded searches as it did in the exact same week of December 2025, and 6.0× as many as in the September week work began (6.5× launch week)'],
    ["ran 3.3× October's daily average in the seven days to 15 December (3.6× the week before launch and 1.8× year-over-year), peaking at 4.8× on 14 December, while site-wide weekly Google clicks climbed 2.9× over the week before launch (2.2× October's weekly average)", "ran 3.6× October's daily average in the seven days to 21 December (3.9× the week before launch and 2.0× year-over-year), peaking at 5.4× on 21 December, while site-wide weekly Google clicks climbed 3.3× over the week before launch (2.5× October's weekly average)"],
    ['Most-cited website in AI search, rising from 43.8% to 55.9% of answers', 'Most-cited website in AI search, rising from 43.8% to 64.7% of answers'],
    ['to 55.9% in the seven days to 16 December 2026. That places it well ahead of Every.org (35.6%), Infinite Giving (27.5%), DonateStock (25.9%) and irs.gov (12.8%).', 'to 64.7% in the seven days to 22 December 2026. That places it well ahead of Every.org (36.6%), Infinite Giving (34.3%), DonateStock (27.8%) and irs.gov (12.7%).'],
    ['to 63.0% over 10–16 December (reaching 65.7% on 16 December). Share of voice rose from 16.8% to 20.6%', 'to 63.9% over 16–22 December (reaching 66.4% on 17 December). Share of voice rose from 16.8% to 20.5%'],
    ['jumped from 16.0% to 22.9%, passing DonateStock as DonateStock slipped from 18.0% to 16.2%', 'jumped from 16.0% to 23.6%, passing DonateStock as DonateStock slipped from 18.0% to 14.7%'],
    ['Answers naming Stock Donator, 2–8 Nov → 10–16 Dec', 'Answers naming Stock Donator, 2–8 Nov → 16–22 Dec'],
    ['Answers citing stockdonator.com, 2–8 Nov → 10–16 Dec', 'Answers citing stockdonator.com, 2–8 Nov → 16–22 Dec'],
    ['46.7% → <strong>68.6%</strong></td><td>38.5% → <strong>65.7% (#1 website)', '46.7% → <strong>67.3%</strong></td><td>38.5% → <strong>79.4% (#1 website)'],
    ['37.8% → <strong>47.9%</strong></td><td>25.4% → <strong>39.7% (#1 stock-donation platform)</strong>', '37.8% → <strong>46.7%</strong></td><td>25.4% → <strong>34.6%</strong>'],
    ['67.8% → <strong>72.8%</strong></td><td>68.6% → <strong>62.6% (#1 website)', '67.8% → <strong>78.2%</strong></td><td>68.6% → <strong>80.5% (#1 website)'],
    ['rose from 38.5% to 65.7% of answers, nearly double the second most-cited website. In ChatGPT, stockdonator.com climbed from 25.4% to 39.7%, overtaking donatestock.com (34.6%). In Google AI Overviews, Stock Donator is now named first in 43.0% of answers (up from 30.2%) at an average position of 1.6.', 'rose from 38.5% to 79.4% of answers, nearly double the second most-cited website, and Gemini now names Stock Donator first in 32.4% of answers (up from 14.3%). In ChatGPT, stockdonator.com climbed from 25.4% to 34.6%, level with donatestock.com (34.3%) and behind every.org (42.2%). In Google AI Overviews, four in five answers now cite stockdonator.com.'],
    ['Weekly nonprofit accounts opened reached 2.6× the November baseline', 'Weekly nonprofit accounts opened reached 4.2× the November baseline'],
    ['rose to 2.3× in the week of 30 November and 2.6× in the complete week of 7 December, reaching 3.7× across the trailing seven days to 16 December.', 'rose to 2.3× in the week of 30 November, 2.6× in the week of 7 December and 4.2× in the complete week of 14 December.'],
    ['final data through 15 December 2026', 'final data through 21 December 2026'],
    ['Published 17 December 2026.', 'Published 17 December 2026; updated 23 December 2026 with Search Console to 21 December, Peec AI to 22 December and PostHog to 20 December.'],
  ], L);

  patches.push({ id, rev: doc._rev, label: L, set: {
    name: 'Stock Donator: 6.2× Page-One Rankings in Seven Weeks',
    projectTitle: 'How Stock Donator turned a site rebuild into 6.2× page-one growth in seven weeks',
    result1Number: '6.2×',
    result1Title: 'Non-branded page-one rankings, week before launch (26 Oct–1 Nov) → 7 days to 21 Dec 2026 (4.5× year-over-year)',
    result2Number: '43.8% → 64.7%',
    result2Title: 'AI answers citing stockdonator.com (#1 most-cited website, same 45 non-branded prompts, 2–8 Nov → 16–22 Dec 2026, Peec AI)',
    result3Number: '4.2×',
    result3Title: 'New nonprofit accounts per week, November baseline → week of 14 Dec 2026 (PostHog)',
    paragraphSummary: 'In seven weeks after launching its rebuilt site, Stock Donator grew page-one non-branded Google rankings 6.2× and widened its #1 lead in AI citations. Page-one non-branded rankings rose 4.5× year-over-year and top-three rankings grew 7.2× versus the week before launch, stockdonator.com rose from 43.8% to 64.7% of AI answers on the same 45 non-branded prompts (Peec AI), and weekly nonprofit accounts opened reached 4.2× the November baseline in the week of 14 December (PostHog).',
    mainBody: body,
    faq: doc.faq.map((f) => f._key === 'faq-2' ? { ...f, answer: swap(f.answer, [
      ['the seven days to 15 December 2026', 'the seven days to 21 December 2026'],
      ['4.0× higher year-over-year (5.5× versus the week before launch)', '4.5× higher year-over-year (6.2× versus the week before launch)'],
      ['impressions are 1.8× higher', 'impressions are 2.0× higher'],
    ], `${L} FAQ`) } : f),
    'instruments.aiSource': 'Peec AI · daily, 2 Nov – 22 Dec 2026 · the same 45 non-branded prompts',
    'instruments.gscSource': 'Google Search Console · daily, 1 Oct – 21 Dec 2026 · indexed to Oct 2026 = 100 · 20 European countries left out',
    'instruments.engineBeforeAfter': { ...doc.instruments.engineBeforeAfter, afterLabel: '16–22 Dec 2026',
      caption: 'Share of answers naming Stock Donator by AI assistant on the same 45 non-branded prompts: Gemini rose from 46.7% to 67.3%, ChatGPT from 37.8% to 46.7%, and Google AI Overviews from 67.8% to 78.2%.',
      rows: doc.instruments.engineBeforeAfter.rows.map((r) => ({ ...r, after: { gemini: 0.673, chatgpt: 0.467, googleAio: 0.782 }[r.engine] })) },
    'instruments.indexedTrend.points': google,
    'instruments.indexedTrend.caption': 'Site-wide impressions per day (20 European countries left out) and clicks per day (all countries), indexed to the October 2026 daily average = 100. The seven days to 21 December ran 3.6× October (3.9× the week before launch and 2.0× the same seven days in December 2025), peaking at 5.4× on 21 December.',
    'instruments.leadGrowth': { ...doc.instruments.leadGrowth, points: accounts, multiple: '4.2×', multipleLabel: 'week of 14 Dec vs. November baseline', source: 'PostHog · weekly, 2 Nov – 20 Dec 2026',
      caption: 'Site-wide nonprofit organization accounts opened per week, indexed to the average of the first four complete weeks after launch (2–29 November = 100). Reached 2.3× in the week of 30 November, 2.6× in the week of 7 December and 4.2× in the complete week of 14 December. Reflects total site-wide signups during year-end giving season, alongside paid search.' },
    'instruments.publishedResult.rows': [
      { _key: 'r-0', unit: 'non-branded Google searches on page one, 26 Oct–1 Nov → 15–21 Dec (4.5× YoY)', value: '6.2×' },
      { _key: 'r-1', unit: 'non-branded Google searches in the top three, same weeks (9.8× vs. launch week)', value: '7.2×' },
      { _key: 'r-2', unit: 'AI answers citing stockdonator.com (#1 website, same 45 non-branded prompts)', value: '43.8% → 64.7%' },
      { _key: 'r-3', unit: 'AI brand visibility, same 45 non-branded prompts (#1 win rate 16.0% → 23.6%)', value: '50.5% → 63.9%' },
      { _key: 'r-4', unit: 'new nonprofit accounts per week, November baseline → week of 14 Dec (PostHog)', value: '4.2×' },
    ],
    'instruments.topicClimb.points': ai,
    'instruments.topicClimb.caption': '50.5% in launch week (2–8 November) to 63.9% over 16–22 December 2026 on ChatGPT, Gemini and Google AI Overviews, reaching 66.4% on 17 December. Measured on the 45 non-branded buyer prompts tracked continuously since 2 November; ten prompts added on 7 November are left out.',
  } });
}

/* ── 2. TRANSALIS ──────────────────────────────────────────────────── */
{
  const id = 'caseStudy-transalis-ai-visibility';
  const doc = await loadReviewed(id, 'foMWfgURk6jwYOIkAxZbAz');
  const L = 'Transalis';
  const { aug, now, daily } = peec.transalis;
  for (const [k, a, n, x] of [['TrueCommerce', '38.3', '39.1', '1.0'], ['Data Interchange', '33.5', '34.0', '1.0'], ['SPS Commerce', '26.9', '30.0', '1.1'], ['Transalis', '8.5', '33.0', '3.9'], ['Cleo', '21.1', '23.9', '1.1'], ['OpenText', '13.4', '18.1', '1.4'], ['Comarch', '2.7', '6.0', '2.2']]) {
    // Peec values are stored to four places; allow the published one-place rounding of an exact half
    if (Math.abs(aug[k] * 100 - Number(a)) > 0.051 || Math.abs(now[k] * 100 - Number(n)) > 0.051) throw new Error(`${L}: ${k} share mismatch`);
    eq(`${L} ${k} multiple`, now[k] / aug[k], x);
  }
  if (Object.keys(now).sort((a, b) => now[b] - now[a]).indexOf('Transalis') !== 2) throw new Error(`${L}: not third`);
  if (Object.keys(now).some((k) => k !== 'Transalis' && now[k] / aug[k] >= now.Transalis / aug.Transalis)) throw new Error(`${L}: not the fastest climb`);
  const g = Object.fromEntries(['base', 'old', 'new'].map((k) => [k, nonBrand(gsc[`tr.${k}`], /transalis/i)]));
  eq(`${L} page one to 15 Dec`, g.old.p1 / g.base.p1, '4.8');
  eq(`${L} page one to 21 Dec`, g.new.p1 / g.base.p1, '4.3');
  eq(`${L} impressions to 21 Dec`, g.new.imp / g.base.imp, '3.0');
  const ai = extendDaily(doc.instruments.topicClimb.points, daily);
  trendHolds(ai.map((p) => p.value), 5, `${L} AI`);
  if (Math.max(...ai.map((p) => p.value)) !== daily['2026-12-21']) throw new Error(`${L}: 21 Dec is not the high`);

  let body = swap(doc.mainBody, [
    ['to 29.5% in the seven days to 16 December 2026 on the 44 buyer prompts tracked unchanged since July (3.5×, Peec AI; 28.2% over the full 30 days to 16 December), the fastest climb of ten tracked EDI providers, passing both OpenText and Cleo to fourth (and reaching third of ten across all 76 active prompts at 29.3%). In the seven days to 16 December, transalis.com became the most-cited website by share of answers across ChatGPT (24.0%), Google AI Overviews (33.0%) and Perplexity (32.1%).', 'to 33.0% in the seven days to 22 December 2026 on the 44 buyer prompts tracked unchanged since July (3.9×, Peec AI; 29.3% over the full 30 days to 22 December), the fastest climb of ten tracked EDI providers, passing OpenText, Cleo and SPS Commerce to third (and reaching second of ten across all 76 active prompts at 32.2%). In the seven days to 22 December, transalis.com was the most-cited website by share of answers on ChatGPT (37.3%), Google AI Overviews (47.1%) and Perplexity (37.7%).'],
    ['Four months later they name it in more than one answer in four, and they cite its own website more than almost any other in the category.', 'Four months later they name it in about one answer in three, and they cite its own website more than any other.'],
    ['Visibility more than tripled, passing OpenText and Cleo to fourth', 'Visibility nearly quadrupled, passing OpenText, Cleo and SPS Commerce to third'],
    ['28.2% across the 30 days to 16 December, and 29.5% in the seven days to 16 December 2026, 3.5× the August level. No other tracked provider grew faster than 1.5× over the same windows. Its share of voice among the ten rose from 6.2% to 16.7% (7d; 17.3% over 30 days), and when named it now comes much earlier in the answer: average position 4.9 in August, 2.9 in the seven days to 16 December (3.0 over 30 days). Across all 76 prompts active in December, Transalis reached 29.3% over 10–16 December (passing SPS Commerce into third of ten) and 27.0% over 30 days.', '29.3% across the 30 days to 22 December, and 33.0% in the seven days to 22 December 2026, 3.9× the August level. None of the five larger rivals in the table grew faster than 1.4× over the same windows; the next-fastest of the ten, Comarch, went from 2.7% to 6.0%. Its share of voice among the ten rose from 6.2% to 20.6% (7d; 18.1% over 30 days), and when named it now comes much earlier in the answer: average position 4.9 in August, 2.8 in the seven days to 22 December (2.9 over 30 days). Across all 76 prompts active in December, Transalis reached 32.2% over 16–22 December (second of ten) and 28.5% over 30 days (third). On the 44 fixed prompts over the full 30 days it is fourth, just behind SPS Commerce (30.4%).'],
    ['<th>17 Nov–16 Dec (30d)</th><th>10–16 Dec (7d)</th>', '<th>23 Nov–22 Dec (30d)</th><th>16–22 Dec (7d)</th>'],
    ['<td>39.1%</td><td>38.7%</td><td>1.0×</td>', '<td>38.5%</td><td>39.1%</td><td>1.0×</td>'],
    ['<td>40.3%</td><td>37.2%</td><td>1.1×</td>', '<td>38.1%</td><td>34.0%</td><td>1.0×</td>'],
    ["<tr><td>SPS Commerce</td><td>26.9%</td><td>30.6%</td><td>32.0%</td><td>1.2×</td></tr>\n<tr><td><strong>Transalis</strong></td><td>8.5%</td><td><strong>28.2%</strong></td><td><strong>29.5%</strong></td><td><strong>3.5×</strong></td></tr>", "<tr><td><strong>Transalis</strong></td><td>8.5%</td><td><strong>29.3%</strong></td><td><strong>33.0%</strong></td><td><strong>3.9×</strong></td></tr>\n<tr><td>SPS Commerce</td><td>26.9%</td><td>30.4%</td><td>30.0%</td><td>1.1×</td></tr>"],
    ['<td>23.3%</td><td>24.1%</td><td>1.1×</td>', '<td>23.3%</td><td>23.9%</td><td>1.1×</td>'],
    ['<td>18.3%</td><td>20.1%</td><td>1.5×</td>', '<td>17.8%</td><td>18.1%</td><td>1.4×</td>'],
    ['to overtake Cleo on both 30-day and 7-day readings, peaking at 34.1% on 11 December 2026.', 'to overtake Cleo on both 30-day and 7-day readings. In the week to 22 December it overtook SPS Commerce too, with its highest day so far, 35.6%, on 21 December 2026.'],
    ['In the seven days to 16 December on the same 44 prompts, transalis.com became the #1 most-cited website by share of answers across ChatGPT (24.0%, ahead of gov.uk at 22.1%), Google AI Overviews (33.0%, ahead of truecommerce.com at 28.8% and youtube.com at 27.1%), and Perplexity (32.1%, ahead of truecommerce.com at 20.8%). It also holds #1 by share of answers across the full 30 days to 16 December on all three AI assistants.', 'In the seven days to 22 December on the same 44 prompts, transalis.com was the #1 most-cited website by share of answers on ChatGPT (37.3%, ahead of truecommerce.com at 23.4% and gov.uk at 19.8%), Google AI Overviews (47.1%, ahead of google.com at 30.2% and truecommerce.com at 26.0%), and Perplexity (37.7%, ahead of cleo.com at 17.5%). It also holds #1 by share of answers across the full 30 days to 22 December on all three AI assistants.'],
    ['Answers naming Transalis, Aug → 10–16 Dec (7d)', 'Answers naming Transalis, Aug → 16–22 Dec (7d)'],
    ['Answers citing transalis.com, Aug → 10–16 Dec (7d)', 'Answers citing transalis.com, Aug → 16–22 Dec (7d)'],
    ['<strong>35.1%</strong></td><td>5.6% (12th) → <strong>24.0% (1st overall; 22.8% / 1st in 30d)', '<strong>40.9%</strong></td><td>5.6% (12th) → <strong>37.3% (1st overall; 26.5% / 1st in 30d)'],
    ['<strong>33.0%</strong></td><td>18.7% (6th) → <strong>33.0% (1st overall; 17.3% / 1st in 30d)', '<strong>35.1%</strong></td><td>18.7% (6th) → <strong>47.1% (1st overall; 22.1% / 1st in 30d)'],
    ['<strong>20.4%</strong></td><td>3.1% (15th) → <strong>32.1% (1st overall; 29.2% / 1st in 30d)', '<strong>23.1%</strong></td><td>3.1% (15th) → <strong>37.7% (1st overall; 30.2% / 1st in 30d)'],
    ['Over the full 30 days to 16 December, brand visibility stood at 34.8% on ChatGPT, 31.3% on Google AI Overviews and 18.4% on Perplexity.', 'Over the full 30 days to 22 December, brand visibility stood at 36.4% on ChatGPT, 32.4% on Google AI Overviews and 19.1% on Perplexity.'],
    ['and impressions from those searches were 2.5× (Google Search Console).', 'and impressions from those searches were 2.5× (Google Search Console). In the seven days to 21 December the page-one figure was 4.3× and impressions rose to 3.0×.'],
    ['without interruption from 27 July to 16 December 2026', 'without interruption from 27 July to 22 December 2026'],
    ['latest windows are 17 November to 16 December (30 days) and 10 to 16 December (7 days)', 'latest windows are 23 November to 22 December (30 days) and 16 to 22 December (7 days)'],
    ['in the week of 8 June and the seven days to 15 December 2026.', 'in the week of 8 June and the seven days to 15 and 21 December 2026.'],
    ['(non-branded page-one rankings 4.8×).</p>', '(non-branded page-one rankings 4.8×); updated 23 December 2026 with Peec AI to 22 December and Search Console to 21 December.</p>'],
  ], L);

  patches.push({ id, rev: doc._rev, label: L, set: {
    name: 'Transalis: 3.9× AI Visibility, #1 Cited Website Across AI Search',
    projectTitle: 'How Transalis nearly quadrupled its AI visibility',
    result1Number: '8.5% → 33.0%',
    result1Title: 'AI visibility on the same 44 buyer prompts tracked since July, 27 Jul–23 Aug → 16–22 Dec 2026 (Peec AI)',
    result2Number: '6th → 3rd of 10',
    result2Title: 'Tracked EDI providers by AI visibility, passing OpenText, Cleo and SPS Commerce, same prompts and windows (Peec AI)',
    paragraphSummary: "Transalis's visibility in AI answers rose from 8.5% to 33.0% on the 44 tracked buyer prompts kept unchanged since July (3.9×), the fastest climb of ten EDI providers tracked by Peec AI, moving from 6th to 3rd ahead of OpenText, Cleo and SPS Commerce (29.3% over the full 30 days to 22 December; 32.2% and 2nd of 10 across all 76 active prompts). Across the seven days to 22 December, transalis.com was the #1 most-cited website by share of answers on ChatGPT (37.3%), Google AI Overviews (47.1%) and Perplexity (37.7%). In Google Search, non-branded searches ranking on page one grew 4.8× from the week the work began to the seven days to 15 December.",
    mainBody: body,
    faq: doc.faq.map((f) => f._key === 'faq-3' ? { ...f, answer: swap(f.answer, [
      ['Transalis reads 29.3% over 10–16 December (third of ten, ahead of SPS Commerce) and 27.0% over 30 days.', 'Transalis reads 32.2% over 16–22 December (second of ten) and 28.5% over 30 days (third).'],
    ], `${L} FAQ`) } : f),
    'instruments.aiSource': 'Peec AI · daily, 28 Jul – 22 Dec 2026 · 44 continuously active July prompts',
    'instruments.topicClimb.points': ai,
    'instruments.topicClimb.caption': '8.5% from 27 July to 23 August to 29.3% over 23 Nov–22 Dec (30d) and 33.0% over 16–22 Dec (7d) on ChatGPT, Google AI Overviews and Perplexity, peaking at 35.6% on 21 December. Uses only the 44 prompts tracked unchanged from July through December.',
    'instruments.engineBeforeAfter': { ...doc.instruments.engineBeforeAfter, afterLabel: '16–22 Dec 2026',
      caption: 'Share of answers naming Transalis, by AI assistant, on the same 44 prompts tracked unchanged since July (7d to 22 December; 30d readings are 36.4% ChatGPT, 32.4% Google AI Overviews and 19.1% Perplexity).',
      rows: doc.instruments.engineBeforeAfter.rows.map((r) => ({ ...r, after: { chatgpt: 0.409, googleAio: 0.351, perplexity: 0.231 }[r.engine] })) },
    'instruments.publishedResult.rows': doc.instruments.publishedResult.rows.map((r) => ({ ...r, ...({
      'r-0': { unit: 'AI visibility, same 44 July prompts, Aug → 16–22 Dec', value: '8.5% → 33.0%' },
      'r-1': { unit: 'tracked EDI providers by AI visibility (passing OpenText, Cleo & SPS Commerce; 2nd across all 76 prompts)', value: '6th → 3rd of 10' },
      'r-2': { unit: 'ChatGPT answers naming Transalis, Aug → 16–22 Dec (7d; 36.4% over 30d)', value: '12.6% → 40.9%' },
    }[r._key] ?? {}) })),
  } });
}

/* ── 3. TRADEMOMENTUM ──────────────────────────────────────────────── */
{
  const id = '760323db-23d1-461e-ae13-f3877d00e24e';
  const doc = await loadReviewed(id, 'foMWfgURk6jwYOIkAyIoPn');
  const L = 'TradeMomentum';
  const eu = byDay(gsc['tmd.eu']);
  const all = byDay(gsc['tmd.all']);
  const pos = (m) => {
    const x = Object.entries(eu).filter(([d]) => d.startsWith(m)).map(([, v]) => v);
    return x.reduce((t, v) => t + v.imp * v.pos, 0) / x.reduce((t, v) => t + v.imp, 0);
  };
  eq(`${L} clicks`, week(all, '2026-12-04', 'clk') / week(all, '2025-09-07', 'clk'), '13.2');
  eq(`${L} impressions Aug 2025 → Nov 2026`, month(eu, '2026-11', 'imp') / month(eu, '2025-08', 'imp'), '32.6');
  eq(`${L} position Sep 2025`, pos('2025-09'), '20.3');
  eq(`${L} position Nov 2026`, pos('2026-11'), '8.9');

  let body = swap(doc.mainBody, [
    [' On its core wedge topic, "trading communities," AI visibility climbed from 21.6% to 49.2% in seven weeks on the same six prompts (weeks of 3 Aug to 21 Sep 2026, Peec AI).', ' Google impressions per day in November 2026 were 32.6x August 2025, the last full month before the work began, and the average Google position moved from about 20 in September 2025 to about 9 in November 2026.'],
    ['Peec AI (AI visibility across the tracked buyer prompts, 75 today)', 'Peec AI (AI visibility across the tracked buyer prompts)'],
    ['Update, 28 September 2026: a year of Google growth, and a topic that caught fire', 'Update, 23 December 2026: fifteen months of Google growth'],
    ['A year of Google Search Console data now tells', 'Fifteen months of Google Search Console data now tell'],
    ['AI search: fifth of 12 tracked brands', 'AI search in September: fifth of 12 tracked brands'],
    ['Across the 72 generic, non-branded buyer prompts tracked today, here is where TradeMomentum sits against', 'The AI figures from here on are September 2026 readings, not current ones. Across the 72 generic, non-branded buyer prompts tracked then, here is where TradeMomentum sat against'],
    ['On raw visibility, TradeMomentum is fifth of the 12 brands tracked: the two decade-old leaders appear in a little over twice as many answers.', 'On raw visibility, TradeMomentum was fifth of the 12 brands tracked: the two decade-old leaders appeared in a little over twice as many answers.'],
    ['so this is a reading of the current set, not a trend', 'so this is a reading of the September set, not a trend'],
    ['On position, TradeMomentum is named at 2.9 on average', 'On position, TradeMomentum was named at 2.9 on average'],
    ['The wedge: where it actually wins', 'The wedge: where it won in September'],
    ['There, TradeMomentum is not mid-pack. It leads.', 'There, in the 30 days to 27 September, TradeMomentum was not mid-pack.'],
    ['By AI engine: Perplexity now leads', 'By AI engine: Perplexity led in September'],
    ['The visibility is not evenly spread across engines', 'The visibility was not evenly spread across engines'],
    ['Perplexity is now the strongest channel, and it also names the brand earliest when it cites. Google AI Overviews, the strongest channel in June, is second. ChatGPT is still the weakest channel and the clearest room to grow: it names the brand in about one answer in fifteen, and late in the answer when it does.', 'Perplexity was the strongest channel in September, and it also named the brand earliest. Google AI Overviews, the strongest channel in June, was second. ChatGPT was the weakest channel and the clearest room to grow: it named the brand in about one answer in fifteen, and late in the answer when it did.'],
    ['The climb, month over month', 'The climb to September, month by month'],
    ['The AI visibility is not a one-time reading. Here is every month on the non-branded prompts, measured on the prompt set as it stood that month.', 'Here is every month from April to September 2026 on the non-branded prompts, measured on the prompt set as it stood that month. September was the high point; AI visibility has come down since.'],
    ["and September's 9.7% is the highest month yet.", "and September's 9.7% was the highest month."],
    ['is the non-branded queries it now ranks for in the US', 'is the non-branded queries it ranked for in the US'],
    ['The headline here is impressions and citations, because that is what is cleanly measurable', 'The headline here is Google clicks and impressions, because that is what is cleanly measurable'],
  ], L);
  body = swapBlock(body, ' Separately, on the specific topic "trading communities,"', '</p>\n<table>', '', L);
  body = swapBlock(body, '<tr><td>AI visibility, "trading communities" (same six prompts)</td>', '</tbody>',
    '<tr><td>Google impressions per day</td><td>Aug 2025, the last full month before the work</td><td>Nov 2026</td><td><strong>32.6x</strong></td></tr>\n<tr><td>Average Google position</td><td>~20 (Sep 2025)</td><td>~9 (Nov 2026)</td><td>onto page one</td></tr>\n', L);

  const set = {
    name: 'TradeMomentum: 13.2x Google clicks per week',
    projectTitle: 'How a niche day-trading brand grew its Google clicks 13x',
    result2Number: '32.6x',
    result2Title: 'Google impressions per day, Aug 2025 (last full month before the work) → Nov 2026',
    result3Number: '20 → 9',
    result3Title: 'Average Google position, Sep 2025 → Nov 2026 (Search Console, rounded)',
    paragraphSummary: "TradeMomentum's Google clicks per week grew 13.2x from the week the engagement began, 1 to 7 September 2025, to the seven days to 4 December 2026, its highest seven days. Google impressions per day reached 32.6x in November 2026 against August 2025, the last full month before the work, and the average Google position moved from about 20 to about 9.",
    mainBody: body,
    'instruments.publishedResult': { ...doc.instruments.publishedResult, positionFrom: 20.3, positionTo: 8.9,
      caption: 'Clicks per week, week of 1 Sep 2025 to the 7 days to 4 Dec 2026; impressions per day, August 2025 to November 2026; position, September 2025 to November 2026, full months. Impressions and position leave out 20 European countries.',
      rows: [{ _key: 'r-1', unit: 'clicks per week', value: '13.2x' }, { _key: 'r-0', unit: 'impressions per day', value: '32.6x' }] },
  };
  if (JSON.stringify(set).includes('49.2')) throw new Error(`${L}: 49.2% is still in the copy`);
  patches.push({ id, rev: doc._rev, label: L, set, unset: ['instruments.topicClimb'] });
}

for (const p of patches) console.log(`${p.label}: ${p.set.result1Number ?? '(result 1 unchanged)'} | ${p.set.result2Number} | ${p.set.result3Number ?? '(result 3 unchanged)'} | ${Object.keys(p.set).length} fields`);
const banned = /[—]|\$100M|autopilot|runs itself/;
for (const p of patches) for (const k of ['name', 'projectTitle', 'paragraphSummary', 'result2Title']) if (banned.test(p.set[k] ?? '')) throw new Error(`${p.label} ${k}: banned wording`);
if (args.includes('--dump')) for (const p of patches) console.log(`\n#### ${p.label}\n${p.set.mainBody}`);
if (!WRITE) {
  console.log('dry run: every figure held in the data files matches (per-assistant and 30-day Peec figures are read by hand); pass --write to publish');
  process.exit(0);
}
const tx = client.transaction();
for (const p of patches) tx.patch(p.id, (x) => (p.unset ? x.ifRevisionId(p.rev).set(p.set).unset(p.unset) : x.ifRevisionId(p.rev).set(p.set)));
await tx.commit();
for (const p of patches) {
  const doc = await client.getDocument(p.id);
  for (const k of ['name', 'mainBody', 'paragraphSummary', 'result2Number']) if (doc[k] !== p.set[k]) throw new Error(`${p.label}: ${k} did not save`);
  console.log(`published ${p.label} (${doc._rev})`);
}
