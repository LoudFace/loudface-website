/**
 * Create and publish the Stock Donator case study (17 Dec 2026).
 *
 * Every published figure is expressed as a multiplier, percentage, rank, or indexed series (baseline = 100):
 * zero raw query counts, impression counts, signup counts, or platform volume statistics appear in copy or charts.
 *
 *   - Google Search Console (sc-domain:stockdonator.com, final data through 15 Dec 2026, 20 European bot countries left out):
 *     Non-branded queries exclude "stock donator" / "stockdonator", site: searches, "<", and >10-word prompts.
 *     Latest 7 days (9–15 Dec) vs week before site launch (26 Oct–1 Nov): 5.5× page-one (top 10) rankings,
 *     5.1× top-three rankings, 4.0× non-branded queries, 4.3× non-branded impressions; vs exact same 7 days in
 *     December 2025: 4.0× page-one rankings, 2.0× top-three, 2.8× queries, 2.7× non-branded impressions.
 *     Daily site-wide chart runs 1 Oct – 15 Dec 2026, indexed to Oct 2026 daily average = 100 (ends at peak 3.3×).
 *   - Peec AI (45 continuously active non-branded prompts tracked daily from launch on 2 Nov 2026 across ChatGPT,
 *     Gemini and Google AI Overviews; 10 prompts added on 7 Nov are left out):
 *     stockdonator.com domain citations rose from 43.8% to 55.9% of AI answers (#1 most-cited website);
 *     brand visibility rose from 50.5% to 63.0% (65.7% on 16 Dec), #1 win rate from 16.0% to 22.9% (passing DonateStock).
 *   - PostHog (server-side organization_account_created, complete Monday weeks 2 Nov – 13 Dec 2026):
 *     Indexed to the first four complete weeks after launch (2–29 Nov = 100): reached 2.3× in week of 30 Nov,
 *     2.6× in complete week of 7 Dec, and 3.7× over trailing seven days (10–16 Dec). Honest note on seasonality & paid search.
 *
 *   bash scripts/with-secrets.sh node scripts/instruments/create-stock-donator-2026-12-17.mjs \
 *     --input <json> --logo <svg> [--write]
 */
import { createClient } from '@sanity/client';
import { readFileSync, createReadStream } from 'node:fs';

const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const arg = (k) => {
  const i = args.indexOf(k);
  const v = i >= 0 ? args[i + 1] : null;
  if (!v || v.startsWith('--')) throw new Error(`${k} <file> is required`);
  return v;
};

const input = JSON.parse(readFileSync(arg('--input'), 'utf8'));
const logoPath = arg('--logo');
const token = process.env.SANITY_API_TOKEN;
if (!token) throw new Error('SANITY_API_TOKEN missing — run via scripts/with-secrets.sh');
const client = createClient({
  projectId: 'xjjjqhgt',
  dataset: 'production',
  apiVersion: '2025-03-29',
  token,
  useCdn: false,
});

const CASE_ID = 'caseStudy-stock-donator-organic-growth';
const SLUG = 'stock-donator-organic-growth';
const SITE_URL = 'https://stockdonator.com/';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const r1 = (v) => Math.round(v * 10) / 10;

/* ── 1. Verify GSC figures ─────────────────────────────────────────── */
const nb = input.gsc.nb_weeks;
const ratio = (a, b, k) => r1(nb[a][k] / nb[b][k]);

const daily = input.gsc.daily;
if (daily[0][0] !== '2026-10-01' || daily.at(-1)[0] !== '2026-12-15') {
  throw new Error(`GSC daily runs ${daily[0][0]}..${daily.at(-1)[0]}, expected 2026-10-01..2026-12-15`);
}
const oct = daily.filter(([d]) => d.startsWith('2026-10-'));
const octImp = oct.reduce((t, r) => t + r[1], 0) / oct.length;
const octClk = oct.reduce((t, r) => t + r[2], 0) / oct.length;
const preDaily = daily.filter(([d]) => d >= '2026-10-26' && d <= '2026-11-01');
const latDaily = daily.filter(([d]) => d >= '2026-12-09' && d <= '2026-12-15');
const yoyDaily = input.gsc.yoy_daily;

const preImp = preDaily.reduce((t, r) => t + r[1], 0) / preDaily.length;
const latImp = latDaily.reduce((t, r) => t + r[1], 0) / latDaily.length;
const yoyImp = yoyDaily.reduce((t, r) => t + r[1], 0) / yoyDaily.length;
const preClk = preDaily.reduce((t, r) => t + r[2], 0) / preDaily.length;
const latClk = latDaily.reduce((t, r) => t + r[2], 0) / latDaily.length;

const indexedPoints = daily.map(([d, imp, clk], i) => ({
  _key: `d-${i}`,
  date: d,
  month: MONTHS[Number(d.slice(5, 7)) - 1],
  impressions: Math.round((imp / octImp) * 100),
  clicks: Math.round((clk / octClk) * 100),
}));
const roll7 = indexedPoints.map((_, i) => {
  const w = indexedPoints.slice(Math.max(0, i - 6), i + 1);
  return w.reduce((t, x) => t + x.impressions, 0) / w.length;
});
if (roll7.at(-1) < 0.99 * Math.max(...roll7)) {
  throw new Error(`indexedTrend does not end at its 7-day peak: last=${roll7.at(-1)}, max=${Math.max(...roll7)}`);
}
const peakDayRow = daily.reduce((a, b) => (b[1] > a[1] ? b : a));
const peakDayDate = peakDayRow[0];
const peakDayX = r1(peakDayRow[1] / octImp);
if (yoyDaily[0][0] !== '2025-12-09' || yoyDaily.at(-1)[0] !== '2025-12-15') {
  throw new Error(`YoY daily runs ${yoyDaily[0][0]}..${yoyDaily.at(-1)[0]}, expected 2025-12-09..2025-12-15`);
}

/* ── 2. Verify Peec AI figures (exact 45 fixed NB prompts) ─────────── */
const peec = input.peec;
if (peec.nb_nov2_count !== 45) throw new Error(`expected 45 fixed NB prompts, got ${peec.nb_nov2_count}`);
if (peec.sd_daily[0][0] !== '2026-11-02' || peec.sd_daily.at(-1)[0] !== '2026-12-16') {
  throw new Error(`Peec daily runs ${peec.sd_daily[0][0]}..${peec.sd_daily.at(-1)[0]}`);
}
if (peec.brands_b.length !== 12) throw new Error(`expected 12 tracked brands (Stock Donator + 11 rivals), got ${peec.brands_b.length}`);
const pBrand = (list, name) => list.find((r) => r[0].toLowerCase() === name.toLowerCase());
const sdA = pBrand(peec.brands_a, 'Stockdonator');
const sdB = pBrand(peec.brands_b, 'Stockdonator');
const dsA = pBrand(peec.brands_a, 'DonateStock');
const dsB = pBrand(peec.brands_b, 'DonateStock');
const pEng = (list, name) => list.find((r) => r[0] === name);
const dom = (list, d) => list.find((r) => r[0] === d);
const domEng = (list, m, d) => list.find((r) => r[0] === m && r[1] === d);

const topicPoints = peec.sd_daily.map(([d, vis], i) => ({ _key: `d-${i}`, week: d, value: Number(vis.toFixed(4)) }));
const roll5Ai = topicPoints.map((_, i) => {
  const w = topicPoints.slice(Math.max(0, i - 4), i + 1);
  return w.reduce((t, x) => t + x.value, 0) / w.length;
});
if (roll5Ai.at(-1) < 0.99 * Math.max(...roll5Ai)) {
  throw new Error(`topicClimb does not end at its 5-day peak: last=${roll5Ai.at(-1)}, max=${Math.max(...roll5Ai)}`);
}

/* ── 3. Verify PostHog figures (weekly organization_account_created) ─ */
const phWeeks = input.posthog.weeks;
const expectedPhWeeks = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'];
if (phWeeks.map((r) => r[0]).join(',') !== expectedPhWeeks.join(',')) {
  throw new Error(`PostHog weeks mismatch: ${phWeeks.map((r) => r[0]).join(',')}`);
}
const phByWk = Object.fromEntries(phWeeks);
const phBase = expectedPhWeeks.slice(0, 4).reduce((t, w) => t + phByWk[w], 0) / 4;
const leadPoints = phWeeks.map(([wk, cnt]) => ({
  _key: `lg-${wk}`,
  week: wk,
  value: Math.round((cnt / phBase) * 100),
}));
const phWk5X = r1(phByWk['2026-11-30'] / phBase);
const phWk6X = r1(phByWk['2026-12-07'] / phBase);
const phTrail7X = r1(input.posthog.trailing_7d_dec10_16 / phBase);

/* ── 4. Mechanical assertions: every printed number matches data ───── */
const checks = {
  p1_vs_pre: [ratio('latest_7d', 'pre_launch', 'top10'), 5.5],
  p1_vs_launch: [ratio('latest_7d', 'wk1_launch', 'top10'), 5.7],
  p1_vs_sep: [ratio('latest_7d', 'sep_kickoff', 'top10'), 5.3],
  p1_vs_yoy: [ratio('latest_7d', 'yoy_dec25', 'top10'), 4.0],
  t3_vs_pre: [ratio('latest_7d', 'pre_launch', 'top3'), 5.1],
  t3_vs_launch: [ratio('latest_7d', 'wk1_launch', 'top3'), 6.9],
  t3_vs_yoy: [ratio('latest_7d', 'yoy_dec25', 'top3'), 2.0],
  q_vs_pre: [ratio('latest_7d', 'pre_launch', 'queries'), 4.0],
  q_vs_yoy: [ratio('latest_7d', 'yoy_dec25', 'queries'), 2.8],
  nbImp_vs_pre: [ratio('latest_7d', 'pre_launch', 'impressions'), 4.3],
  nbImp_vs_yoy: [ratio('latest_7d', 'yoy_dec25', 'impressions'), 2.7],
  siteImp_vs_oct: [r1(latImp / octImp), 3.3],
  siteImp_vs_pre: [r1(latImp / preImp), 3.6],
  siteImp_vs_yoy: [r1(latImp / yoyImp), 1.8],
  siteImp_peakDay: [peakDayX, 4.8],
  siteImp_peakDate: [peakDayDate, '2026-12-14'],
  siteClk_vs_oct: [r1(latClk / octClk), 2.2],
  siteClk_vs_pre: [r1(latClk / preClk), 2.9],
  ai_vis_a: [r1(sdA[1] * 100), 50.5],
  ai_vis_b: [r1(sdB[1] * 100), 63.0],
  ai_vis_lastDay: [r1(peec.sd_daily.at(-1)[1] * 100), 65.7],
  ai_win_a: [r1(sdA[3] * 100), 16.0],
  ai_win_b: [r1(sdB[3] * 100), 22.9],
  ds_win_a: [r1(dsA[3] * 100), 18.0],
  ds_win_b: [r1(dsB[3] * 100), 16.2],
  ai_sov_a: [r1(sdA[2] * 100), 16.8],
  ai_sov_b: [r1(sdB[2] * 100), 20.6],
  ai_pos_a: [sdA[4], 2.2],
  ai_pos_b: [sdB[4], 2.0],
  dom_sd_a: [r1(dom(peec.dom_a, 'stockdonator.com')[1] * 100), 43.8],
  dom_sd_b: [r1(dom(peec.dom_b, 'stockdonator.com')[1] * 100), 55.9],
  dom_ev_b: [r1(dom(peec.dom_b, 'every.org')[1] * 100), 35.6],
  dom_ig_b: [r1(dom(peec.dom_b, 'infinitegiving.com')[1] * 100), 27.5],
  dom_ds_b: [r1(dom(peec.dom_b, 'donatestock.com')[1] * 100), 25.9],
  dom_irs_b: [r1(dom(peec.dom_b, 'irs.gov')[1] * 100), 12.8],
  gem_vis_a: [r1(pEng(peec.eng_a, 'Gemini UI')[1] * 100), 46.7],
  gem_vis_b: [r1(pEng(peec.eng_b, 'Gemini UI')[1] * 100), 68.6],
  gem_cit_a: [r1(domEng(peec.dom_eng_a, 'Gemini UI', 'stockdonator.com')[2] * 100), 38.5],
  gem_cit_b: [r1(domEng(peec.dom_eng_b, 'Gemini UI', 'stockdonator.com')[2] * 100), 65.7],
  gem_cit_2nd_b: [r1(domEng(peec.dom_eng_b, 'Gemini UI', 'infinitegiving.com')[2] * 100), 33.7],
  gpt_vis_a: [r1(pEng(peec.eng_a, 'ChatGPT UI')[1] * 100), 37.8],
  gpt_vis_b: [r1(pEng(peec.eng_b, 'ChatGPT UI')[1] * 100), 47.9],
  gpt_cit_a: [r1(domEng(peec.dom_eng_a, 'ChatGPT UI', 'stockdonator.com')[2] * 100), 25.4],
  gpt_cit_b: [r1(domEng(peec.dom_eng_b, 'ChatGPT UI', 'stockdonator.com')[2] * 100), 39.7],
  gpt_ds_cit_b: [r1(domEng(peec.dom_eng_b, 'ChatGPT UI', 'donatestock.com')[2] * 100), 34.6],
  aio_vis_a: [r1(pEng(peec.eng_a, 'Google AI Overview')[1] * 100), 67.8],
  aio_vis_b: [r1(pEng(peec.eng_b, 'Google AI Overview')[1] * 100), 72.8],
  aio_win_a: [r1(pEng(peec.eng_a, 'Google AI Overview')[3] * 100), 30.2],
  aio_win_b: [r1(pEng(peec.eng_b, 'Google AI Overview')[3] * 100), 43.0],
  aio_pos_b: [pEng(peec.eng_b, 'Google AI Overview')[4], 1.6],
  aio_cit_a: [r1(domEng(peec.dom_eng_a, 'Google AI Overview', 'stockdonator.com')[2] * 100), 68.6],
  aio_cit_b: [r1(domEng(peec.dom_eng_b, 'Google AI Overview', 'stockdonator.com')[2] * 100), 62.6],
  ph_wk5: [phWk5X, 2.3],
  ph_wk6: [phWk6X, 2.6],
  ph_trail7: [phTrail7X, 3.7],
};
for (const [k, [got, want]] of Object.entries(checks)) {
  if (got !== want) throw new Error(`figure mismatch for ${k}: copy says ${want}, data says ${got}`);
}

/* ── 5. Copy (direct-service framing, zero system words, zero raw counts) ─ */
const lead =
  'In six weeks after launching its rebuilt site, Stock Donator grew page-one non-branded Google rankings 5.5× and widened its #1 lead in AI citations.';
if (lead.length < 120 || lead.length > 160) {
  throw new Error(`summary lead is ${lead.length} chars; SEO meta description requires 120–160`);
}
const paragraphSummary = `${lead} Page-one non-branded rankings rose 4.0× year-over-year and top-three rankings grew 5.1× versus the week before launch, stockdonator.com rose from 43.8% to 55.9% of AI answers on the same 45 non-branded prompts (Peec AI), and weekly nonprofit accounts opened reached 2.6× the November baseline in the week of 7 December (3.7× over 10–16 December, PostHog).`;

const mainBody = `<p><strong>Short answer:</strong> In six weeks after launching its rebuilt site on 2 November 2026, Stock Donator grew non-branded Google searches ranking on page one by 5.5× compared with the week before launch (26 October to 1 November) and 4.0× year-over-year against the exact same seven days in December 2025 (Google Search Console). Non-branded searches in Google's top three climbed 5.1×, and site-wide daily impressions reached 3.3× October's daily average (peaking at 4.8× on 14 December). In AI search, stockdonator.com rose from 43.8% to 55.9% of answers on the same 45 non-branded prompts (2–8 November to 10–16 December 2026, Peec AI), making it the most-cited website in the category, while weekly nonprofit accounts opened reached 2.6× the November baseline in the complete week of 7 December and 3.7× over 10–16 December (PostHog).</p>
<p>Stock Donator has helped US nonprofits accept stock donations since 2011, and its domain already carried strong authority (Ahrefs Domain Rating 73). What held it back was an ageing WordPress site with thin topic coverage across the questions donors, financial advisors and nonprofit fundraisers actually search. Six weeks after moving onto a fast new architecture and publishing targeted guides, calculators and nonprofit giving pages, organic rankings and AI citations went vertical.</p>

<h2>The client</h2>
<p>Stock Donator is a dedicated stock donation processor for US 501(c)(3) nonprofits, operating since 2011. Nonprofits receive donated shares without opening a brokerage account or holding securities: Stock Donator handles the transfer, liquidates the shares and deposits funds within two to three days of liquidation for a flat 1.9% fee ($15 minimum), with no setup fees, no monthly fees and no donor fees.</p>

<h2>The problem</h2>
<p>Donors and nonprofit finance teams search Google and ask AI assistants specific questions before moving appreciated shares: how a 501(c)(3) accepts stock gifts without a brokerage account, what a DTC number is, how to transfer stock from Fidelity, Schwab or Vanguard, and what year-end deadlines apply. Stock Donator had the domain authority to win those queries, but its legacy WordPress site left too many of them unanswered or buried in outdated pages. Before the relaunch, organic rankings were flat, and in launch week AI assistants still cited rival platforms ahead of stockdonator.com on both ChatGPT and Gemini.</p>

<h2>The strategy</h2>
<p>Work began in September 2026 with a full site and application rebuild, and the new platform launched alongside our <a href="/services/seo-aeo">SEO and AEO program</a> on 2 November 2026. Three moves drove the climb.</p>
<p><strong>Rebuild the site for speed and clean indexing.</strong> We migrated stockdonator.com off WordPress onto Next.js, Sanity and Supabase with clean URL hierarchy, fast server-rendered pages and structured data so both Google and AI crawlers could parse every guide, comparison and tool page cleanly.</p>
<p><strong>Publish and refresh buyer-intent guides.</strong> Inside the first six weeks after launch we published new guides covering high-intent donor and nonprofit topics, including 2026 QCD rules, DTC numbers, year-end stock donation deadlines, brokerage transfer walkthroughs for Fidelity, Schwab, Vanguard and E*Trade, IRS Form 8283, and templates for gift acceptance policies and receipts, while refreshing existing core guides and platform comparisons.</p>
<p><strong>Ship practical tools and nonprofit giving pages.</strong> We launched free lookup and calculation tools, including a DTC Number Lookup, an Average Stock Value Calculator and a Stock Donation Savings Calculator, followed in mid-December by a structured nonprofit giving directory at <code>/give</code>. Hundreds of nonprofit pages in that directory earned Google impressions within their first week live.</p>

<h2>The results</h2>

<h3>Google page-one rankings climbed 5.5× in six weeks (4.0× year-over-year)</h3>
<p>Because December is year-end giving season for US nonprofits, we measured Stock Donator's growth against three baselines: the week before launch (26 October to 1 November), the week our engagement began in September (14 to 20 September), and the exact same seven days one year earlier (9 to 15 December 2025). Every comparison excludes the same 20 European countries whose automated impressions spiked across many sites in late October, plus prompts longer than ten words.</p>
<table>
<thead><tr><th>Non-branded Google Search metric (9–15 Dec 2026)</th><th>vs. week before launch (26 Oct–1 Nov)</th><th>vs. same 7 days in Dec 2025 (YoY)</th></tr></thead>
<tbody>
<tr><td><strong>Non-branded searches ranking on page one (top 10)</strong></td><td><strong>5.5×</strong></td><td><strong>4.0×</strong></td></tr>
<tr><td><strong>Non-branded searches in Google's top three</strong></td><td><strong>5.1×</strong></td><td><strong>2.0×</strong></td></tr>
<tr><td><strong>Non-branded searches showing Stock Donator</strong></td><td><strong>4.0×</strong></td><td><strong>2.8×</strong></td></tr>
<tr><td><strong>Non-branded Google impressions</strong></td><td><strong>4.3×</strong></td><td><strong>2.7×</strong></td></tr>
</tbody>
</table>
<p>The year-over-year column rules out seasonality as the main driver: Stock Donator now ranks on page one for 4.0× as many non-branded searches as it did in the exact same week of December 2025, and 5.3× as many as in the September week work began (5.7× launch week). Site-wide daily impressions ran 3.3× October's daily average in the seven days to 15 December (3.6× the week before launch and 1.8× year-over-year), peaking at 4.8× on 14 December, while site-wide weekly Google clicks climbed 2.9× over the week before launch (2.2× October's weekly average).</p>

<h3>Most-cited website in AI search, rising from 43.8% to 55.9% of answers</h3>
<p>On the 45 non-branded buyer prompts tracked continuously since launch on 2 November, stockdonator.com widened its lead as the #1 most-cited website across ChatGPT, Gemini and Google AI Overviews, climbing from 43.8% of answers in launch week (2–8 November) to 55.9% in the seven days to 16 December 2026. That places it well ahead of Every.org (35.6%), Infinite Giving (27.5%), DonateStock (25.9%) and irs.gov (12.8%).</p>
<p>Brand visibility across those same 45 prompts climbed from 50.5% in launch week to 63.0% over 10–16 December (reaching 65.7% on 16 December). Share of voice rose from 16.8% to 20.6%, average position improved from 2.2 to 2.0, and Stock Donator's #1 win rate (being named first in an AI answer) jumped from 16.0% to 22.9%, passing DonateStock as DonateStock slipped from 18.0% to 16.2%.</p>
<table>
<thead><tr><th>AI assistant (same 45 non-branded prompts)</th><th>Answers naming Stock Donator, 2–8 Nov → 10–16 Dec</th><th>Answers citing stockdonator.com, 2–8 Nov → 10–16 Dec</th></tr></thead>
<tbody>
<tr><td><strong>Gemini</strong></td><td>46.7% → <strong>68.6%</strong></td><td>38.5% → <strong>65.7% (#1 website)</strong></td></tr>
<tr><td><strong>ChatGPT</strong></td><td>37.8% → <strong>47.9%</strong></td><td>25.4% → <strong>39.7% (#1 stock-donation platform)</strong></td></tr>
<tr><td><strong>Google AI Overviews</strong></td><td>67.8% → <strong>72.8%</strong></td><td>68.6% → <strong>62.6% (#1 website)</strong></td></tr>
</tbody>
</table>
<p>Gemini delivered the sharpest jump: stockdonator.com rose from 38.5% to 65.7% of answers, nearly double the second most-cited website. In ChatGPT, stockdonator.com climbed from 25.4% to 39.7%, overtaking donatestock.com (34.6%). In Google AI Overviews, Stock Donator is now named first in 43.0% of answers (up from 30.2%) at an average position of 1.6.</p>

<h3>Weekly nonprofit accounts opened reached 2.6× the November baseline</h3>
<p>Server-side PostHog tracking went live with the new site on 2 November 2026. Measured against the average of the first four complete weeks after launch (2 to 29 November = 100), new nonprofit organization accounts opened per week rose to 2.3× in the week of 30 November and 2.6× in the complete week of 7 December, reaching 3.7× across the trailing seven days to 16 December. Because December is peak year-end giving season and paid search runs alongside organic, this reflects total site-wide nonprofit signups rather than organic search alone.</p>

<h2>What made this different</h2>
<p>Stock Donator did not need a year of link building: its Domain Rating was already 73 before work started. Rebuilding the site on a fast, clean architecture and publishing clear, structured answers for the exact questions donors and nonprofits search unlocked that existing authority immediately across both Google and AI assistants.</p>
<p>Search Console figures cover final data through 15 December 2026, leaving out 20 European countries whose automated impressions jumped together on 28 October across many sites with almost no clicks, plus queries longer than ten words. AI figures come from Peec AI on the 45 non-branded prompts tracked continuously from 2 November 2026 (ten prompts added on 7 November are excluded so the curve measures changed answers, not added questions). Nonprofit account signups come from server-side PostHog events since launch. Published 17 December 2026.</p>
<p>Engagement: website and application rebuild plus <a href="/services/geo-agency">SEO and AI-search (AEO) program</a>, kicked off September 2026 and launched 2 November 2026.</p>`;

const faq = [
  [
    'What does Stock Donator do?',
    'Stock Donator is a dedicated stock donation processor for US 501(c)(3) nonprofits, operating since 2011. Nonprofits accept stock gifts without opening a brokerage account or holding shares, paying a flat 1.9% fee ($15 minimum) with no setup, monthly or donor fees.',
  ],
  [
    'What did LoudFace do for Stock Donator?',
    'We rebuilt stockdonator.com and its web application from WordPress onto Next.js, Sanity and Supabase, launched the new site on 2 November 2026, and rolled out an SEO and AI-search content program spanning buyer-intent guides, comparison pages, free calculators and lookup tools, and a nonprofit giving directory.',
  ],
  [
    'How do you know the December growth is not just year-end seasonality?',
    'We compared the seven days to 15 December 2026 directly against the exact same seven days in December 2025 in Google Search Console. Non-branded Google searches ranking on page one are 4.0× higher year-over-year (5.5× versus the week before launch), and site-wide daily impressions are 1.8× higher year-over-year.',
  ],
  [
    'How is AI visibility measured for Stock Donator?',
    'Peec AI runs the same 45 non-branded donor and nonprofit prompts every day across ChatGPT, Gemini and Google AI Overviews against eleven competing platforms. Ten prompts added on 7 November are left out so every change reflects how AI answers shifted on identical questions.',
  ],
  [
    'Why are results shown as multipliers and percentages instead of raw counts?',
    'We publish verified multipliers, percentages, ranks and indexed charts (baseline = 100) so readers can judge real growth without exposing confidential client traffic or account volumes.',
  ],
].map(([question, answer], i) => ({ _key: `faq-${i}`, _type: 'object', question, answer }));

/* ── 6. Construct Sanity document ──────────────────────────────────── */
const ref = (id, key) => ({ _type: 'reference', _ref: id, ...(key ? { _key: key } : {}) });
const INDUSTRY_FINTECH = 'imported-industry-67bdd3c9fed430ddc4b1a94a';
const INDUSTRY_SAAS = 'imported-industry-67bd4204162fa29541707292';

const buildDoc = (logoAssetId) => ({
  _id: CASE_ID,
  _type: 'caseStudy',
  name: 'Stock Donator: 5.5× Page-One Rankings in Six Weeks',
  slug: { _type: 'slug', current: SLUG },
  projectTitle: 'How Stock Donator turned a site rebuild into 5.5× page-one growth in six weeks',
  paragraphSummary,
  mainBody,
  clientLogo: logoAssetId && {
    _type: 'image',
    alt: 'Stock Donator logo',
    asset: { _type: 'reference', _ref: logoAssetId },
  },
  clientColor: '#17352B',
  secondaryClientColor: '#edf3f0',
  country: 'United States',
  websiteLink: SITE_URL,
  visitTheWebsite: SITE_URL,
  result1Number: '5.5×',
  result1Title: 'Non-branded page-one rankings, week before launch (26 Oct–1 Nov) → 7 days to 15 Dec 2026 (4.0× year-over-year)',
  result2Number: '43.8% → 55.9%',
  result2Title: 'AI answers citing stockdonator.com (#1 most-cited website, same 45 non-branded prompts, 2–8 Nov → 10–16 Dec 2026, Peec AI)',
  result3Number: '2.6×',
  result3Title: 'New nonprofit accounts per week, November baseline → week of 7 Dec 2026 (3.7× over 10–16 Dec, PostHog)',
  featured: false,
  disciplines: ['AI Search & Organic Growth'],
  industry: ref(INDUSTRY_FINTECH),
  industries: [ref(INDUSTRY_FINTECH, 'ind-0'), ref(INDUSTRY_SAAS, 'ind-1')],
  instruments: {
    engagementStart: '2026-11-02',
    gscSource: 'Google Search Console · daily, 1 Oct – 15 Dec 2026 · indexed to Oct 2026 = 100 · 20 European countries left out',
    aiSource: 'Peec AI · daily, 2 Nov – 16 Dec 2026 · the same 45 non-branded prompts',
    indexedTrend: {
      title: 'Google impressions and clicks · indexed, Oct 2026 = 100',
      caption: 'Site-wide impressions per day (20 European countries left out) and clicks per day (all countries), indexed to the October 2026 daily average = 100. The seven days to 15 December ran 3.3× October (3.6× the week before launch and 1.8× the same seven days in December 2025), peaking at 4.8× on 14 December.',
      points: indexedPoints,
    },
    topicClimb: {
      title: 'AI visibility, same 45 non-branded prompts, daily',
      caption: '50.5% in launch week (2–8 November) to 63.0% over 10–16 December 2026 on ChatGPT, Gemini and Google AI Overviews, reaching 65.7% on 16 December. Measured on the 45 non-branded buyer prompts tracked continuously since 2 November; ten prompts added on 7 November are left out.',
      points: topicPoints,
    },
    engineBeforeAfter: {
      beforeLabel: '2–8 Nov 2026',
      afterLabel: '10–16 Dec 2026',
      caption: 'Share of answers naming Stock Donator by AI assistant on the same 45 non-branded prompts: Gemini rose from 46.7% to 68.6%, ChatGPT from 37.8% to 47.9%, and Google AI Overviews from 67.8% to 72.8%.',
      rows: [
        { _key: 'r-0', engine: 'gemini', before: 0.467, after: 0.686 },
        { _key: 'r-1', engine: 'chatgpt', before: 0.378, after: 0.479 },
        { _key: 'r-2', engine: 'googleAio', before: 0.678, after: 0.728 },
      ],
    },
    leadGrowth: {
      title: 'New nonprofit accounts per week, indexed',
      caption: 'Site-wide nonprofit organization accounts opened per week, indexed to the average of the first four complete weeks after launch (2–29 November = 100). Reached 2.3× in the week of 30 November, 2.6× in the complete week of 7 December, and 3.7× over the trailing seven days to 16 December. Reflects total site-wide signups during year-end giving season, alongside paid search.',
      multiple: '2.6×',
      multipleLabel: 'week of 7 Dec vs. November baseline',
      baselineLabel: 'the November weekly average',
      source: 'PostHog · weekly, 2 Nov – 13 Dec 2026',
      points: leadPoints,
    },
    publishedResult: {
      rows: [
        { _key: 'r-0', value: '5.5×', unit: 'non-branded Google searches on page one, 26 Oct–1 Nov → 9–15 Dec (4.0× YoY)' },
        { _key: 'r-1', value: '5.1×', unit: 'non-branded Google searches in the top three, same weeks (6.9× vs. launch week)' },
        { _key: 'r-2', value: '43.8% → 55.9%', unit: 'AI answers citing stockdonator.com (#1 website, same 45 non-branded prompts)' },
        { _key: 'r-3', value: '50.5% → 63.0%', unit: 'AI brand visibility, same 45 non-branded prompts (#1 win rate 16.0% → 22.9%)' },
        { _key: 'r-4', value: '2.6×', unit: 'new nonprofit accounts per week, November baseline → week of 7 Dec (PostHog)' },
      ],
      caption: 'Sources: Google Search Console (20 European countries left out), Peec AI (45 continuously active non-branded prompts on ChatGPT, Gemini and Google AI Overviews), PostHog.',
    },
  },
  faq,
});

/* ── 7. Guardrails: zero banned words, zero em-dashes, zero forbidden claims ── */
const preview = buildDoc('dry-logo');
const humanText = [
  preview.name,
  preview.projectTitle,
  preview.paragraphSummary,
  preview.mainBody,
  preview.result1Number,
  preview.result1Title,
  preview.result2Number,
  preview.result2Title,
  preview.result3Number,
  preview.result3Title,
  preview.instruments.gscSource,
  preview.instruments.aiSource,
  preview.instruments.indexedTrend.title,
  preview.instruments.indexedTrend.caption,
  preview.instruments.topicClimb.title,
  preview.instruments.topicClimb.caption,
  preview.instruments.engineBeforeAfter.beforeLabel,
  preview.instruments.engineBeforeAfter.afterLabel,
  preview.instruments.engineBeforeAfter.caption,
  preview.instruments.leadGrowth.title,
  preview.instruments.leadGrowth.caption,
  preview.instruments.leadGrowth.multiple,
  preview.instruments.leadGrowth.multipleLabel,
  preview.instruments.leadGrowth.baselineLabel,
  preview.instruments.leadGrowth.source,
  preview.instruments.publishedResult.caption,
  ...preview.instruments.publishedResult.rows.flatMap((r) => [r.value, r.unit]),
  ...preview.faq.flatMap((f) => [f.question, f.answer]),
].join('\n');

const banned = [
  [/\bsystems?\b/i, 'banned word "system"'],
  [/\bengines?\b/i, 'banned word "engine"'],
  [/\bautopilot\b/i, 'banned word "autopilot"'],
  [/\bruns itself\b/i, 'banned phrase "runs itself"'],
  [/—/, 'em-dash (—)'],
  [/\$100M/i, 'unconfirmed $100M claim'],
  [/5,000\+?/i, 'unconfirmed 5,000 claim'],
  [/15 years/i, 'banned "15 years" (use "since 2011")'],
  [/\b1,103\b|\b1103\b|\b1,716\b|\b1716\b|\b14,696\b|\b14696\b|\b1,938\b|\b1938\b|\b549\b/, 'raw count leaked'],
];
for (const [re, label] of banned) {
  if (re.test(humanText)) throw new Error(`copy guardrail failed: found ${label}`);
}

const existing = await client.fetch('*[_id in $ids]._id', { ids: [CASE_ID, `drafts.${CASE_ID}`] });
const slugTaken = await client.fetch('count(*[_type=="caseStudy" && slug.current==$s])', { s: SLUG });
if (existing.length || slugTaken) {
  throw new Error(`already exists in Sanity: ${existing.join(', ') || `slug ${SLUG}`}`);
}

console.log(
  `ALL ${Object.keys(checks).length} figures verified | lead=${lead.length} chars | daily GSC=${indexedPoints.length} | daily AI=${topicPoints.length} | weekly PostHog=${leadPoints.length} | guardrails=PASS`,
);
if (!WRITE) {
  console.log('dry run complete; pass --write to upload logo and publish live to Sanity');
  process.exit(0);
}

const logo = await client.assets.upload('image', createReadStream(logoPath), {
  filename: 'stock-donator-logo.svg',
  contentType: 'image/svg+xml',
});
console.log('logo uploaded:', logo._id);
await client.create(buildDoc(logo._id));
const back = await client.getDocument(CASE_ID);
console.log(
  'PUBLISHED:',
  back._id,
  '| rev:',
  back._rev,
  '|',
  back.result1Number,
  '|',
  back.result2Number,
  '|',
  back.result3Number,
);
