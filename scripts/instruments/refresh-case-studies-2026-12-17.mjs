/**
 * Refresh seven existing LoudFace case studies with verified new highs (17 Dec 2026).
 *
 * Uses final Google Search Console data through 15 Dec 2026 (20 European countries excluded where applicable),
 * Peec AI data through 16 Dec 2026 (fixed unchanged prompt panels), and Ahrefs free Domain Rating (17 Dec 2026).
 *
 * Studies updated:
 *   1. Delshad Legal   — non-cel clicks/wk 27.1× → 30.0× (wk 29 Nov); site-wide imp 26.4× → 36.7× (7d to 5 Dec);
 *                        Peec 46p SoV 39.2% → 41.0% (30 Nov–6 Dec) & 30d 34.7% → 38.1% (to 16 Dec).
 *   2. Hayes Media     — NB searches 30.4× → 37.2×, NB page-1 77.5× → 107.5×, NB imp 22.9× → 32.7× (9–15 Dec);
 *                        site-wide daily imp (noEU) 10.5× → 17.0× (7d to 8 Dec, peak day 21.3× on 3 Dec).
 *   3. Transalis       — Peec 44p vis 8.5% → 29.5% (3.5×, 10–16 Dec; 28.2% 30d; 34.1% peak 11 Dec; 3rd of 10 on all 76);
 *                        transalis.com #1 most-cited website on ChatGPT (24.0%), AIO (33.0%), Perplexity (32.1%);
 *                        GSC NB page-1 3.9× → 4.8× (9–15 Dec).
 *   4. Pond            — GSC NB imp (3-query + 20 EU out) 41× → 59× (7d to 15 Dec; 25× Aug); upwork alternatives pos 7.5.
 *   5. TradeMomentum   — GSC clicks/wk 12.0x → 13.2x (7d to 4 Dec); daily imp vs Sep low 141× (141.1×, 7d to 4 Dec).
 *   6. Genie Teacher   — Peec AI wk 7 Dec 17.57% vis / 23.1% SoV (topicClimb extended to peak); 10–16 Dec 82p 18.6% / 23.3% (2nd of 7).
 *   7. LoudFace        — GSC daily imp (noEU) 5.7× → 6.0× (7d to 6 Dec); Ahrefs DR 29 → 42 (17 Dec).
 *
 *   op run --env-file=... -- node scripts/instruments/refresh-case-studies-2026-12-17.mjs \
 *     --gsc <gsc.json> --peec <peec.json> --peec-true <peec_true.json> [--write]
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
const peecTrue = JSON.parse(readFileSync(arg('--peec-true'), 'utf8'));

const token = process.env.SANITY_API_TOKEN;
if (!token) throw new Error('SANITY_API_TOKEN missing');
const client = createClient({
  projectId: 'xjjjqhgt',
  dataset: 'production',
  apiVersion: '2025-03-29',
  token,
  useCdn: false,
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const r1 = (v) => Math.round(v * 10) / 10;
const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const monthOf = (d) => MONTHS[Number(d.slice(5, 7)) - 1];

const swap = (text, pairs, label) => {
  let out = text;
  for (const [from, to] of pairs) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`${label}: expected 1 match, found ${n} for "${from.slice(0, 100)}"`);
    out = out.replace(from, to);
  }
  return out;
};

const assertTrendHolds = (values, label, minRatio = 0.8) => {
  const max = Math.max(...values);
  const last = values.at(-1);
  if (!(last >= minRatio * max)) {
    throw new Error(`${label}: trendHolds failed (last=${last}, max=${max}, ratio=${(last / max).toFixed(3)})`);
  }
};

const rolling = (vals, n) =>
  vals.map((_, i) => {
    const w = vals.slice(Math.max(0, i - n + 1), i + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });

async function loadReviewed(id, expectRev) {
  const doc = await client.getDocument(id);
  if (!doc) throw new Error(`missing doc ${id}`);
  if (doc._rev !== expectRev) throw new Error(`${id}: rev ${doc._rev} !== expected ${expectRev}`);
  const draft = await client.getDocument(`drafts.${id}`);
  if (draft) throw new Error(`${id}: unpublished draft exists`);
  return doc;
}

const patches = [];

/* ── 1. DELSHAD LEGAL ──────────────────────────────────────────────── */
{
  const id = 'caseStudy-delshad-legal-content-engine';
  const doc = await loadReviewed(id, 'VU9mKKQs3oPGags5XCwujJ');
  const dl = gsc.delshad;

  const marDays = Object.keys(dl.site_daily).filter((d) => d.startsWith('2026-03-'));
  const marImp = marDays.reduce((t, d) => t + dl.site_daily[d].imp, 0) / 31;
  const marClk = marDays.reduce((t, d) => t + dl.site_daily[d].clk, 0) / 31;

  // Verify non-cel weekly clicks
  const sumWeek = (wk) => {
    let s = 0;
    for (let i = 0; i < 7; i++) s += dl.noncel_daily_clicks[plus(wk, i)];
    return s;
  };
  const baseNc = sumWeek('2026-06-07');
  if (baseNc !== 52) throw new Error(`Delshad non-cel base=${baseNc}, expected 52`);
  const wk22 = sumWeek('2026-11-22');
  const wk29 = sumWeek('2026-11-29');
  const wk06 = sumWeek('2026-12-06');
  if (r1(wk29 / baseNc) !== 30.0 || r1(wk06 / baseNc) !== 27.1) {
    throw new Error(`Delshad wk 29 Nov / 6 Dec mismatch: ${r1(wk29 / baseNc)} / ${r1(wk06 / baseNc)}`);
  }

  const existingClicks = doc.instruments.clickGrowth.points;
  if (existingClicks.at(-1)?.week !== '2026-11-15') {
    throw new Error(`Delshad clickGrowth ends at ${existingClicks.at(-1)?.week}, expected 2026-11-15`);
  }
  const clickPoints = [
    ...existingClicks,
    { _key: 'cg-2026-11-22', week: '2026-11-22', value: Math.round((wk22 / baseNc) * 100) },
    { _key: 'cg-2026-11-29', week: '2026-11-29', value: Math.round((wk29 / baseNc) * 100) },
  ];
  assertTrendHolds(clickPoints.map((p) => p.value), 'Delshad clickGrowth', 0.999);

  // Extend site-wide daily indexedTrend from 2026-11-21 to 2026-12-05 peak (36.7× imp, 34.5× clk, pos 7.5)
  const winDec5 = Array.from({ length: 7 }, (_, i) => plus('2026-12-05', -i));
  const impDec5 = r1(winDec5.reduce((t, d) => t + dl.site_daily[d].imp, 0) / 7 / marImp);
  const clkDec5 = r1(winDec5.reduce((t, d) => t + dl.site_daily[d].clk, 0) / 7 / marClk);
  const posDec5 = r1(
    winDec5.reduce((t, d) => t + dl.site_daily[d].imp * dl.site_daily[d].pos, 0) /
      winDec5.reduce((t, d) => t + dl.site_daily[d].imp, 0),
  );
  if (impDec5 !== 36.7 || clkDec5 !== 34.5 || posDec5 !== 7.5) {
    throw new Error(`Delshad 7d to 5 Dec mismatch: ${impDec5} / ${clkDec5} / ${posDec5}`);
  }

  const existingTrend = doc.instruments.indexedTrend.points;
  if (existingTrend.at(-1)?.date !== '2026-11-20') {
    throw new Error(`Delshad indexedTrend ends at ${existingTrend.at(-1)?.date}, expected 2026-11-20`);
  }
  const extraTrend = [];
  for (let d = '2026-11-21', idx = existingTrend.length; d <= '2026-12-05'; d = plus(d, 1), idx++) {
    extraTrend.push({
      _key: `d-${idx}`,
      date: d,
      month: monthOf(d),
      impressions: Math.round((dl.site_daily[d].imp / marImp) * 100),
      clicks: Math.round((dl.site_daily[d].clk / marClk) * 100),
    });
  }
  const indexedPoints = [...existingTrend, ...extraTrend];
  assertTrendHolds(rolling(indexedPoints.map((p) => p.impressions), 7), 'Delshad indexedTrend', 0.999);

  // Verify Delshad Peec figures before patching
  const dl30 = peec.dl_30d_top3.find(([n]) => n === 'Delshad Legal');
  const dl7 = peec.dl_7d_dec6.find(([n]) => n === 'Delshad Legal');
  const sh7 = peec.dl_7d_dec6.find(([n]) => n.startsWith('Shegerian'));
  const dlAll7 = peecTrue.dl_all_dec6.find(([n]) => n === 'Delshad Legal');
  const dlAll30 = peecTrue.dl_all_30d.find(([n]) => n === 'Delshad Legal');
  const dlDom = peec.dl_dom_30d.find(([d]) => d === 'delshadlegal.com');
  if (
    r1(dl30[1] * 100) !== 38.1 ||
    r1(dl7[1] * 100) !== 41.0 ||
    r1(sh7[1] * 100) !== 27.8 ||
    r1(dlAll7[1] * 100) !== 34.2 ||
    r1(dlAll30[1] * 100) !== 31.4 ||
    r1(dlDom[1] * 100) !== 21.8
  ) {
    throw new Error('Delshad Peec figure verification failed');
  }

  // Extend topicClimb from 2026-12-03 through 2026-12-06 (7d to 6 Dec = 41.0% SoV)
  const existingTopic = doc.instruments.topicClimb.points;
  if (existingTopic.at(-1)?.week !== '2026-12-02') {
    throw new Error(`Delshad topicClimb ends at ${existingTopic.at(-1)?.week}, expected 2026-12-02`);
  }
  const extraTopic = peecTrue.dl_daily_true
    .filter(([d]) => d > '2026-12-02' && d <= '2026-12-06')
    .map(([d, sov], i) => ({ _key: `d-${existingTopic.length + i}`, week: d, value: Number(sov.toFixed(4)) }));
  const topicPoints = [...existingTopic, ...extraTopic];
  assertTrendHolds(rolling(topicPoints.map((p) => p.value), 5), 'Delshad topicClimb', 0.9);

  const summary = swap(
    doc.paragraphSummary,
    [
      [
        'reached 27.1× the week of 7 June in the week of 15 November 2026',
        'reached 30.0× the week of 7 June in the week of 29 November 2026',
      ],
      [
        'in the seven days to 20 November site-wide impressions per day ran 26.4× the March average.',
        'in the seven days to 5 December site-wide impressions per day ran 36.7× the March average and clicks 34.5×.',
      ],
      [
        'holds 34.7% share of voice over the 30 days to 2 December and 39.2% over the seven days to 2 December on the 46 buyer prompts kept unchanged since September (33.5% across all 60 active prompts in the seven days to 2 December)',
        'holds 38.1% share of voice over the 30 days to 16 December (peaking at 41.0% over the seven days to 6 December) on the 46 buyer prompts kept unchanged since September (34.2% across all 60 active prompts in the seven days to 6 December)',
      ],
    ],
    'Delshad summary',
  );

  const mainBody = swap(
    doc.mainBody,
    [
      [
        'Delshad Legal holds 34.7% AI share of voice over the 30 days to 2 December 2026 and 39.2% over the seven days to 2 December on the 46 buyer prompts kept unchanged since September (Peec AI; 33.5% across all 60 currently active prompts in the seven days to 2 December), first of 12 tracked Los Angeles employment firms at an average mention rank of 1.2, up from 0.13% in the week of 8 June 2026. Over the same 30 days, delshadlegal.com is cited in 22.9% of AI answers (22.4% across all 60 active prompts), second of all websites behind only ca.gov. Google clicks per week outside the celebrity-case pages are 27.1× the week of 7 June, measured in Google Search Console for the week of 15 November',
        'Delshad Legal holds 38.1% AI share of voice over the 30 days to 16 December 2026 (peaking at 41.0% over the seven days to 6 December) on the 46 buyer prompts kept unchanged since September (Peec AI; 34.2% across all 60 currently active prompts in the seven days to 6 December), first of 12 tracked Los Angeles employment firms at an average mention rank of 1.2, up from 0.13% in the week of 8 June 2026. Over the same 30 days, delshadlegal.com is cited in 21.8% of AI answers (19.7% across all 60 active prompts), second of all websites behind only ca.gov. Google clicks per week outside the celebrity-case pages are 30.0× the week of 7 June, measured in Google Search Console for the week of 29 November',
      ],
      [
        'in the seven days to 20 November, impressions per day ran 26.4× the March average and clicks per day 22.8×',
        'in the seven days to 5 December, impressions per day ran 36.7× the March average and clicks per day 34.5×',
      ],
      [
        'and the seven days to 20 November reached 26.4× impressions and 22.8× clicks per day, at an average position of 6.6.',
        'the seven days to 20 November reached 26.4× impressions and 22.8× clicks per day, and the seven days to 5 December reached 36.7× impressions and 34.5× clicks per day, at an average position of 7.5.',
      ],
      [
        '<h3>Update, 3 December 2026: AI share of voice hit 39.2%, and delshadlegal.com is the second most-cited website behind ca.gov</h3>',
        '<h3>Update, 17 December 2026: AI share of voice hit 41.0%, and non-celebrity Google clicks reached 30.0×</h3>',
      ],
      [
        'Peec AI puts Delshad Legal\'s AI share of voice at <strong>34.7%</strong> over the 30 days to 2 December (up from 31.9% over the 30 days to 27 September; 32.4% on the wider September panel) and <strong>39.2%</strong> over the seven days to 2 December, first of the 12 tracked employment-law firms and nearly thirteen points ahead of the next firm (Shegerian &amp; Associates at 26.4%), at an average mention rank of <strong>1.2</strong>. Overall AI visibility on those same 46 prompts doubled from 4.9% in late September to 7.2% over the 30 days to 2 December and <strong>9.9%</strong> over the seven days to 2 December. Across all 60 prompts active in December, Delshad Legal still ranks first of 12 at 33.5% share of voice (8.8% visibility, average mention rank 1.1) over the seven days to 2 December (29.4% over 30 days).',
        'Peec AI puts Delshad Legal\'s AI share of voice at <strong>38.1%</strong> over the 30 days to 16 December (up from 31.9% over the 30 days to 27 September; 32.4% on the wider September panel) and <strong>41.0%</strong> over the seven days to 6 December, first of the 12 tracked employment-law firms and more than thirteen points ahead of the next firm (Shegerian &amp; Associates at 27.8%), at an average mention rank of <strong>1.2</strong>. Overall AI visibility on those same 46 prompts rose from 4.9% in late September to <strong>8.9%</strong> over the 30 days to 16 December (8.8% over 30 Nov–6 Dec). Across all 60 prompts active in December, Delshad Legal still ranks first of 12 at 34.2% share of voice over the seven days to 6 December (31.4% over the 30 days to 16 December).',
      ],
      [
        '<tr><td><strong>3 Nov–2 Dec 2026 (30d, same 46 prompts)</strong></td><td><strong>34.7%</strong></td><td><strong>1st of 12</strong></td><td><strong>27.1× (week of 15 Nov)</strong></td></tr>\n<tr><td><strong>26 Nov–2 Dec 2026 (7d, same 46 prompts)</strong></td><td><strong>39.2% (33.5% all 60)</strong></td><td><strong>1st of 12</strong></td><td><strong>week of 29 Nov in progress</strong></td></tr>',
        '<tr><td><strong>17 Nov–16 Dec 2026 (30d, same 46 prompts)</strong></td><td><strong>38.1%</strong></td><td><strong>1st of 12</strong></td><td><strong>30.0× peak (week of 29 Nov)</strong></td></tr>\n<tr><td><strong>30 Nov–6 Dec 2026 (7d, same 46 prompts)</strong></td><td><strong>41.0% (34.2% all 60)</strong></td><td><strong>1st of 12</strong></td><td><strong>30.0× (week of 29 Nov)</strong></td></tr>',
      ],
      [
        'Broken down by engine over the 30 days to 2 December on the same 46 prompts: Google AI Overviews reached <strong>42.5%</strong> share of voice and <strong>12.2%</strong> visibility (rising to 51.2% share of voice and 19.2% visibility in the seven days to 2 December), ChatGPT held <strong>36.1%</strong> share of voice and <strong>5.5%</strong> visibility (average rank tightening from 2.1 in September to <strong>1.1</strong>), and Gemini reached <strong>21.5%</strong> share of voice and <strong>4.0%</strong> visibility (26.0% and 5.0% in 7d, rank 1.0). The citation scoreboard explains why: over the 30 days to 2 December, <strong>delshadlegal.com</strong> is cited in <strong>22.9%</strong> of answers on the 46 unchanged prompts (<strong>22.4%</strong> across all 60 active prompts) — second of all websites behind only California\'s state portal <strong>ca.gov</strong> (35.7% / 33.9%), and more than three times the citations of justia.com (8.9%) or eeoc.gov (8.6%).',
        'Broken down by AI assistant over the 30 days to 16 December on the same 46 prompts: Google AI Overviews reached <strong>45.9%</strong> share of voice and <strong>17.2%</strong> visibility (rising to 61.4% share of voice in the seven days to 6 December), ChatGPT held <strong>37.1%</strong> share of voice and <strong>5.5%</strong> visibility (average rank tightening from 2.1 in September to <strong>1.1</strong>), and Gemini reached <strong>25.2%</strong> share of voice and <strong>4.1%</strong> visibility (29.7% and 4.7% in 30 Nov–6 Dec, rank 1.1). The citation scoreboard explains why: over the 30 days to 16 December, <strong>delshadlegal.com</strong> is cited in <strong>21.8%</strong> of answers on the 46 unchanged prompts (<strong>19.7%</strong> across all 60 active prompts), second of all websites behind only California\'s state portal <strong>ca.gov</strong> (35.0% / 36.5%), and well over double justia.com (8.7%) or eeoc.gov (8.0%).',
      ],
      [
        'reached 16.0× in the week of 18 October, 22.6× in the week of 25 October, 26.8× in the week of 1 November and 27.1× in the week of 15 November.',
        'reached 16.0× in the week of 18 October, 22.6× in the week of 25 October, 26.8× in the week of 1 November, 27.1× in the week of 15 November and 30.0× in the week of 29 November (holding at 27.1× in the week of 6 December).',
      ],
      [
        '<p>Updated 3 December 2026 with Peec AI data to 2 December',
        '<p>Updated 17 December 2026 with Search Console data to 15 December (non-celebrity clicks reach 30.0× in the week of 29 November; daily impressions peak at 36.7× and clicks at 34.5× in the seven days to 5 December) and Peec AI data to 16 December (46 unchanged prompts reach 41.0% share of voice in 30 Nov–6 Dec and 38.1% over the 30 days to 16 December; Domain Rating held at 25 and PostHog enquiries keep their November window); previously updated 3 December 2026 with Peec AI data to 2 December',
      ],
    ],
    'Delshad mainBody',
  );

  patches.push({
    id,
    rev: doc._rev,
    label: 'Delshad Legal',
    set: {
      result1Number: '30.0×',
      result1Title: 'Google clicks per week outside the celebrity-case pages, week of 7 Jun → week of 29 Nov 2026',
      paragraphSummary: summary,
      mainBody,
      'instruments.gscSource': 'Google Search Console · indexed to Mar 2026 = 100 · daily to 5 Dec 2026 (weekly clicks to 15 Dec)',
      'instruments.aiSource': 'Peec AI · daily to 6 Dec 2026 (30d to 16 Dec noted) · 46 prompts kept unchanged since Sep 2026 (60 active today)',
      'instruments.clickGrowth.points': clickPoints,
      'instruments.indexedTrend.points': indexedPoints,
      'instruments.indexedTrend.caption':
        'Impressions per day rose 3.4× from May 2026, before the work, to August, 6.8× the March average over 1–25 September, 14.5× over 1–16 October, 26.4× in the seven days to 20 November, and 36.7× in the seven days to 5 December, the high so far (clicks 34.5×). Daily to 5 Dec 2026, indexed to the average March day = 100.',
      'instruments.topicClimb.points': topicPoints,
      'instruments.topicClimb.caption':
        '0.13% in the week of 8 June to 41.0% in the seven days to 6 December 2026 (38.1% over the 30 days to 16 December) on the 46 buyer prompts kept unchanged since September; first of the twelve tracked employment-law firms (34.2% across all 60 active prompts over 30 Nov–6 Dec). The prompt set was rebuilt in late July and early August, and consolidated in November.',
      'instruments.engineBeforeAfter': {
        ...doc.instruments.engineBeforeAfter,
        afterLabel: '17 Nov–16 Dec 2026',
        caption:
          'Visibility, the share of all tracked answers naming the firm, by AI assistant on the 46 prompts kept unchanged since September: from near-zero in June to 17.2% on Google AI Overviews, 5.5% on ChatGPT and 4.1% on Gemini over the 30 days to 16 December. Share of voice among the 12 tracked firms is the headline figure.',
        rows: [
          { _key: 'r-0', engine: 'chatgpt', before: 0.0014, after: 0.0551 },
          { _key: 'r-1', engine: 'gemini', before: 0.001, after: 0.0406 },
          { _key: 'r-2', engine: 'googleAio', before: 0, after: 0.1723 },
        ],
      },
      'instruments.publishedResult': {
        caption: 'Average rank 1.2 when cited, 30 days to 16 Dec 2026 (46 unchanged prompts). Sources: Peec AI, Google Search Console, Ahrefs.',
        rows: [
          { _key: 'r-0', unit: 'AI share of voice, week of 8 Jun → 7 days to 6 Dec (38.1% over 30d; same 46 prompts)', value: '0.13% → 41.0%' },
          { _key: 'r-1', unit: 'tracked Los Angeles employment firms (30d to 16 Dec and 7d to 6 Dec)', value: '1st of 12' },
          { _key: 'r-2', unit: 'Google clicks per week outside the celebrity pages, week of 7 Jun → week of 29 Nov', value: '30.0×' },
          { _key: 'r-3', unit: 'Ahrefs Domain Rating, 1 Jun → 26 Oct', value: '4.9 → 25' },
        ],
      },
    },
  });
}

/* ── 2. HAYES MEDIA ────────────────────────────────────────────────── */
{
  const id = 'caseStudy-hayes-media-organic-leads';
  const doc = await loadReviewed(id, 'VU9mKKQs3oPGags5XCrRM1');
  const hm = gsc.hayes;

  const qX = r1(hm.w_latest.queries / hm.w0.queries);
  const p1X = r1(hm.w_latest.top10 / hm.w0.top10);
  const impX = r1(hm.w_latest.imp / hm.w0.imp);
  if (qX !== 37.2 || p1X !== 107.5 || impX !== 32.7) {
    throw new Error(`Hayes NB mismatch: ${qX} / ${p1X} / ${impX}`);
  }

  const w0Days = Array.from({ length: 7 }, (_, i) => plus('2026-09-02', i));
  const baseImp = w0Days.reduce((t, d) => t + hm.daily[d].noeu_imp, 0) / 7;
  const baseClk = w0Days.reduce((t, d) => t + hm.daily[d].all_clk, 0) / 7;
  const days = Object.keys(hm.daily).filter((d) => d <= '2026-12-08').sort();
  const indexedPoints = days.map((d, i) => ({
    _key: `d-${i}`,
    date: d,
    month: monthOf(d),
    impressions: Math.round((hm.daily[d].noeu_imp / baseImp) * 100),
    clicks: Math.round((hm.daily[d].all_clk / baseClk) * 100),
  }));
  const roll7 = rolling(indexedPoints.map((p) => p.impressions), 7);
  assertTrendHolds(roll7, 'Hayes indexedTrend', 0.999);
  const peak7X = r1(roll7.at(-1) / 100);
  const bestDayX = r1(hm.daily['2026-12-03'].noeu_imp / baseImp);
  if (peak7X !== 17.0 || bestDayX !== 21.3) throw new Error(`Hayes daily mismatch: ${peak7X} / ${bestDayX}`);

  const summary = swap(
    doc.paragraphSummary,
    [
      [
        'grew 30.4× from the program’s first week (2–8 September 2026) to the seven days to 1 December, and the non-branded searches where it ranks on page one grew 77.5×.',
        'grew 37.2× from the program’s first week (2–8 September 2026) to the seven days to 15 December, and the non-branded searches where it ranks on page one grew 107.5×.',
      ],
    ],
    'Hayes summary',
  );

  const mainBody = swap(
    doc.mainBody,
    [
      [
        'grew 30.4× and the non-branded searches where it ranks on Google’s first page grew 77.5×, from the program’s first week (2–8 September 2026) to the seven days to 1 December.',
        'grew 37.2× and the non-branded searches where it ranks on Google’s first page grew 107.5×, from the program’s first week (2–8 September 2026) to the seven days to 15 December.',
      ],
      ['<h3>Google: 30.4× the searches, 77.5× on page one</h3>', '<h3>Google: 37.2× the searches, 107.5× on page one</h3>'],
      [
        '<th>Program’s first week (2–8 Sep) → 7 days to 1 Dec 2026</th>',
        '<th>Program’s first week (2–8 Sep) → 7 days to 15 Dec 2026</th>',
      ],
      [
        '<tr><td><strong>Non-branded searches that show Hayes Media</strong></td><td><strong>30.4×</strong></td></tr>',
        '<tr><td><strong>Non-branded searches that show Hayes Media</strong></td><td><strong>37.2×</strong></td></tr>',
      ],
      [
        '<tr><td><strong>Non-branded searches where it ranks on page one</strong></td><td><strong>77.5×</strong></td></tr>',
        '<tr><td><strong>Non-branded searches where it ranks on page one</strong></td><td><strong>107.5×</strong></td></tr>',
      ],
      ['<tr><td>Non-branded impressions</td><td>22.9×</td></tr>', '<tr><td>Non-branded impressions</td><td>32.7×</td></tr>'],
      [
        '<tr><td>All impressions, branded included</td><td>10.5×</td></tr>',
        '<tr><td>All impressions, branded included (7d peak to 8 Dec)</td><td>17.0×</td></tr>',
      ],
      [
        'The climb is steepest at the end of the window: the best day in it, 1 December, ran 18.5× the first week’s daily average (the last complete Monday week, 23 to 29 November, ran 25.6× non-branded searches and 52.5× on page one).',
        'The climb steepened through early December: site-wide daily impressions peaked at 17.0× the first week’s daily average across the seven days to 8 December, with 3 December hitting 21.3× on its own.',
      ],
      [
        'Updated 3 December 2026 with Search Console data to 1 December (same 20 European countries left out) and Ahrefs Domain Rating to 3 December.</p>',
        'Updated 3 December 2026 with Search Console data to 1 December (same 20 European countries left out) and Ahrefs Domain Rating to 3 December. Updated 17 December 2026 with Search Console data to 15 December (non-branded searches 37.2× and page-one rankings 107.5×; daily impressions chart ends on the 8 December 7-day peak at 17.0×; Ahrefs Domain Rating keeps its 3 December reading).</p>',
      ],
    ],
    'Hayes mainBody',
  );

  patches.push({
    id,
    rev: doc._rev,
    label: 'Hayes Media',
    set: {
      result2Number: '37.2×',
      result2Title: 'Non-branded Google searches that show Hayes Media, program’s first week (2–8 Sep) → 7 days to 15 Dec 2026 (Search Console)',
      result3Number: '107.5×',
      paragraphSummary: summary,
      mainBody,
      'instruments.gscSource':
        'Google Search Console · daily, 2 Sep – 8 Dec 2026 (non-branded search counts to 15 Dec) · indexed to 2–8 Sep = 100 · impressions from 20 European countries whose searches jumped together on 28 Oct across many sites, with almost no clicks, are left out',
      'instruments.indexedTrend.points': indexedPoints,
      'instruments.indexedTrend.caption':
        'Impressions per day, indexed to the program’s first week (2–8 September 2026) = 100. The seven days to 8 December averaged 17.0× that week, the high so far (daily to 8 Dec 2026, single-day high 21.3× on 3 December).',
      'instruments.publishedResult': {
        caption: 'Sources: Google Search Console; Ahrefs; lead and revenue figures from Hayes Media.',
        rows: [
          { _key: 'r-0', unit: 'non-branded searches that show Hayes Media, 2–8 Sep → 7 days to 15 Dec', value: '37.2×' },
          { _key: 'r-1', unit: 'non-branded searches ranking on Google’s first page, same weeks', value: '107.5×' },
          { _key: 'r-2', unit: 'closed from one search lead in the first month', value: '$6,000' },
          { _key: 'r-3', unit: 'Ahrefs Domain Rating, 4 Sep → 3 Dec 2026', value: '1 → 7' },
        ],
      },
    },
  });
}

/* ── 3. TRANSALIS ──────────────────────────────────────────────────── */
{
  const id = 'caseStudy-transalis-ai-visibility';
  const doc = await loadReviewed(id, 'H63Bvg8Qh0vNvWrvHOL0G0');

  // Verify Peec 44-prompt metrics
  const findB = (list, n) => list.find((r) => r[0] === n);
  const tr7 = findB(peec.tr_7d, 'Transalis');
  const tr30 = findB(peec.tr_30d, 'Transalis');
  const peakDay = Math.max(...peec.tr_daily.map((r) => r[1]));
  if (r1(tr7[1] * 100) !== 29.5 || r1(tr30[1] * 100) !== 28.2 || r1(peakDay * 100) !== 34.1) {
    throw new Error(`Transalis Peec mismatch: 7d=${tr7[1]} 30d=${tr30[1]} peak=${peakDay}`);
  }
  const trDom7 = peecTrue.tr_dom_7d_by_pct;
  const trDom30 = peecTrue.tr_dom_30d_by_pct;
  if (
    trDom7['ChatGPT UI'][0][0] !== 'transalis.com' ||
    trDom7['Google AI Overview'][0][0] !== 'transalis.com' ||
    trDom7['Perplexity UI'][0][0] !== 'transalis.com' ||
    r1(trDom7['ChatGPT UI'][0][1] * 100) !== 24.0 ||
    r1(trDom7['Google AI Overview'][0][1] * 100) !== 33.0 ||
    r1(trDom7['Perplexity UI'][0][1] * 100) !== 32.1 ||
    r1(trDom30['ChatGPT UI'][0][1] * 100) !== 22.8 ||
    r1(trDom30['Google AI Overview'][0][1] * 100) !== 17.3 ||
    r1(trDom30['Perplexity UI'][0][1] * 100) !== 29.2
  ) {
    throw new Error('Transalis citation #1 verification failed');
  }
  const existingTopic = doc.instruments.topicClimb.points;
  if (existingTopic.at(-1)?.week !== '2026-12-02') {
    throw new Error(`Transalis topicClimb ends at ${existingTopic.at(-1)?.week}, expected 2026-12-02`);
  }
  const extraTopic = peec.tr_daily
    .filter(([d]) => d > '2026-12-02')
    .map(([d, vis], i) => ({ _key: `d-${existingTopic.length + i}`, week: d, value: Number(vis.toFixed(4)) }));
  const topicPoints = [...existingTopic, ...extraTopic];
  assertTrendHolds(rolling(topicPoints.map((p) => p.value), 5), 'Transalis topicClimb r5', 0.9);
  assertTrendHolds(rolling(topicPoints.map((p) => p.value), 7), 'Transalis topicClimb r7', 0.999);

  const summary = swap(
    doc.paragraphSummary,
    [
      [
        "Transalis's visibility in AI answers rose from 8.5% to 27.1% on the 44 tracked buyer prompts kept unchanged since July (3.2×), the fastest climb of ten EDI providers tracked by Peec AI, moving from 6th to 4th ahead of both OpenText and Cleo (26.3% over the full 30 days to 2 December; 27.3% across all 76 currently active prompts). ChatGPT now names it in 34.8% of answers (up from 12.6%) and cites transalis.com in 20.2% of answers over 30 days (first among EDI providers; 21.4% and 1st of all websites in the seven days to 2 December). Google AI Overviews name it in 29.6% of answers and cite transalis.com in 23.2% (2nd behind only YouTube). In Google Search, non-branded searches ranking on page one grew 3.9× from the week the work began to the seven days to 1 December.",
        "Transalis's visibility in AI answers rose from 8.5% to 29.5% on the 44 tracked buyer prompts kept unchanged since July (3.5×), the fastest climb of ten EDI providers tracked by Peec AI, moving from 6th to 4th ahead of OpenText and Cleo (28.2% over the full 30 days to 16 December; 29.3% and 3rd of 10 across all 76 active prompts). Across the seven days to 16 December, transalis.com became the #1 most-cited website by share of answers on ChatGPT (24.0%), Google AI Overviews (33.0%) and Perplexity (32.1%). In Google Search, non-branded searches ranking on page one grew 4.8× from the week the work began to the seven days to 15 December.",
      ],
    ],
    'Transalis summary',
  );

  const mainBody = swap(
    doc.mainBody,
    [
      [
        "Transalis's visibility in AI answers rose from 8.5% in August (27 July to 23 August) to 27.1% in the seven days to 2 December 2026 on the 44 buyer prompts tracked unchanged since July (3.2×, Peec AI; 26.3% over the full 30 days to 2 December), the fastest climb of ten tracked EDI providers, passing both OpenText and Cleo to fourth. ChatGPT now names Transalis in 34.8% of answers over 30 days (up from 12.6%) and cites transalis.com more than any other EDI provider (20.2% over 30 days, and 21.4% — first of all websites — in the seven days to 2 December). Google AI Overviews name it in 29.6% of answers and cite transalis.com in 23.2% (second behind only youtube.com), and Perplexity cites it in 25.0% (second behind only cleo.com). In Google Search, non-branded searches ranking on page one grew 3.9× from the week the work began to the seven days to 1 December.",
        "Transalis's visibility in AI answers rose from 8.5% in August (27 July to 23 August) to 29.5% in the seven days to 16 December 2026 on the 44 buyer prompts tracked unchanged since July (3.5×, Peec AI; 28.2% over the full 30 days to 16 December), the fastest climb of ten tracked EDI providers, passing both OpenText and Cleo to fourth (and reaching third of ten across all 76 active prompts at 29.3%). In the seven days to 16 December, transalis.com became the most-cited website by share of answers across ChatGPT (24.0%), Google AI Overviews (33.0%) and Perplexity (32.1%). In Google Search, non-branded searches ranking on page one grew 4.8× from the week the work began to the seven days to 15 December.",
      ],
      [
        'On the 44 buyer prompts tracked unchanged from July through December, Transalis was named in 8.5% of AI answers from 27 July to 23 August, 26.3% across the 30 days to 2 December, and 27.1% in the seven days to 2 December 2026 — 3.2× the August level. No other tracked provider grew faster than 1.3× over the same windows. Its share of voice among the ten rose from 6.2% to 17.4% (7d; 17.0% over 30 days), and when named it now comes much earlier in the answer: average position 4.9 in August, 3.0 in the seven days to 2 December (3.2 over 30 days). Across all 76 prompts active in December, Transalis reads 27.3% (7d) and 27.0% (30d), also fourth of ten.',
        'On the 44 buyer prompts tracked unchanged from July through December, Transalis was named in 8.5% of AI answers from 27 July to 23 August, 28.2% across the 30 days to 16 December, and 29.5% in the seven days to 16 December 2026, 3.5× the August level. No other tracked provider grew faster than 1.5× over the same windows. Its share of voice among the ten rose from 6.2% to 16.7% (7d; 17.3% over 30 days), and when named it now comes much earlier in the answer: average position 4.9 in August, 2.9 in the seven days to 16 December (3.0 over 30 days). Across all 76 prompts active in December, Transalis reached 29.3% over 10–16 December (passing SPS Commerce into third of ten) and 27.0% over 30 days.',
      ],
      [
        '<thead><tr><th>Provider (same 44 July prompts)</th><th>Aug 2026</th><th>3 Nov–2 Dec (30d)</th><th>26 Nov–2 Dec (7d)</th><th>Change (7d vs Aug)</th></tr></thead>\n<tbody>\n<tr><td>Data Interchange</td><td>33.5%</td><td>46.4%</td><td>41.2%</td><td>1.2×</td></tr>\n<tr><td>TrueCommerce</td><td>38.3%</td><td>39.4%</td><td>37.5%</td><td>1.0×</td></tr>\n<tr><td>SPS Commerce</td><td>26.9%</td><td>29.3%</td><td>29.4%</td><td>1.1×</td></tr>\n<tr><td><strong>Transalis</strong></td><td>8.5%</td><td><strong>26.3%</strong></td><td><strong>27.1%</strong></td><td><strong>3.2×</strong></td></tr>\n<tr><td>Cleo</td><td>21.1%</td><td>23.2%</td><td>20.2%</td><td>1.0×</td></tr>\n<tr><td>OpenText</td><td>13.4%</td><td>17.5%</td><td>16.6%</td><td>1.2×</td></tr>\n</tbody>',
        '<thead><tr><th>Provider (same 44 July prompts)</th><th>Aug 2026</th><th>17 Nov–16 Dec (30d)</th><th>10–16 Dec (7d)</th><th>Change (7d vs Aug)</th></tr></thead>\n<tbody>\n<tr><td>TrueCommerce</td><td>38.3%</td><td>39.1%</td><td>38.7%</td><td>1.0×</td></tr>\n<tr><td>Data Interchange</td><td>33.5%</td><td>40.3%</td><td>37.2%</td><td>1.1×</td></tr>\n<tr><td>SPS Commerce</td><td>26.9%</td><td>30.6%</td><td>32.0%</td><td>1.2×</td></tr>\n<tr><td><strong>Transalis</strong></td><td>8.5%</td><td><strong>28.2%</strong></td><td><strong>29.5%</strong></td><td><strong>3.5×</strong></td></tr>\n<tr><td>Cleo</td><td>21.1%</td><td>23.3%</td><td>24.1%</td><td>1.1×</td></tr>\n<tr><td>OpenText</td><td>13.4%</td><td>18.3%</td><td>20.1%</td><td>1.5×</td></tr>\n</tbody>',
      ],
      [
        'peaking above 30% on individual days in late November (30.3% on 19 and 25 November).',
        'peaking at 34.1% on 11 December 2026.',
      ],
      [
        '<h3>ChatGPT, Google AI Overviews and Perplexity now cite transalis.com near the top</h3>\n<p>Over the 30 days to 2 December on the same 44 prompts, transalis.com is the most-cited EDI provider website in both ChatGPT (20.2% of answers, second overall behind only gov.uk; and 21.4% — first of all websites — in the seven days to 2 December) and Google AI Overviews (23.2% of answers, second by citations behind only youtube.com). Perplexity cites transalis.com in 25.0% of answers, second behind only cleo.com.</p>\n<table>\n<thead><tr><th>Engine (same 44 July prompts)</th><th>Answers naming Transalis, Aug → 3 Nov–2 Dec (30d)</th><th>Answers citing transalis.com, Aug → 3 Nov–2 Dec (30d)</th></tr></thead>\n<tbody>\n<tr><td>ChatGPT</td><td>12.6% → <strong>34.8%</strong></td><td>5.6% (12th) → <strong>20.2% (2nd overall, 1st EDI vendor; 21.4% / 1st in 7d)</strong></td></tr>\n<tr><td>Google AI Overviews</td><td>11.7% → <strong>29.6%</strong></td><td>18.7% (6th) → <strong>23.2% (2nd by citations, 1st EDI vendor)</strong></td></tr>\n<tr><td>Perplexity</td><td>1.1% → <strong>14.5%</strong></td><td>3.1% (15th) → <strong>25.0% (2nd overall)</strong></td></tr>\n</tbody>\n</table>\n<p>Over the seven days to 2 December, brand visibility held or climbed further across Google AI Overviews (30.9%) and Perplexity (16.6%) and stood at 33.8% on ChatGPT.</p>',
        '<h3>ChatGPT, Google AI Overviews and Perplexity all cite transalis.com first</h3>\n<p>In the seven days to 16 December on the same 44 prompts, transalis.com became the #1 most-cited website by share of answers across ChatGPT (24.0%, ahead of gov.uk at 22.1%), Google AI Overviews (33.0%, ahead of truecommerce.com at 28.8% and youtube.com at 27.1%), and Perplexity (32.1%, ahead of truecommerce.com at 20.8%). It also holds #1 by share of answers across the full 30 days to 16 December on all three AI assistants.</p>\n<table>\n<thead><tr><th>AI assistant (same 44 July prompts)</th><th>Answers naming Transalis, Aug → 10–16 Dec (7d)</th><th>Answers citing transalis.com, Aug → 10–16 Dec (7d)</th></tr></thead>\n<tbody>\n<tr><td>ChatGPT</td><td>12.6% → <strong>35.1%</strong></td><td>5.6% (12th) → <strong>24.0% (1st overall; 22.8% / 1st in 30d)</strong></td></tr>\n<tr><td>Google AI Overviews</td><td>11.7% → <strong>33.0%</strong></td><td>18.7% (6th) → <strong>33.0% (1st overall; 17.3% / 1st in 30d)</strong></td></tr>\n<tr><td>Perplexity</td><td>1.1% → <strong>20.4%</strong></td><td>3.1% (15th) → <strong>32.1% (1st overall; 29.2% / 1st in 30d)</strong></td></tr>\n</tbody>\n</table>\n<p>Over the full 30 days to 16 December, brand visibility stood at 34.8% on ChatGPT, 31.3% on Google AI Overviews and 18.4% on Perplexity.</p>',
      ],
      [
        '<h3>Google: 3.9× the searches on page one</h3>\n<p>The same content lifted Transalis in Google Search. In the seven days to 1 December 2026, the searches outside Transalis\'s own name where transalis.com ranks on Google\'s first page were 3.9× the week the work began (8 to 14 June), and impressions from those searches were 2.3× (Google Search Console).',
        '<h3>Google: 4.8× the searches on page one</h3>\n<p>The same content lifted Transalis in Google Search. In the seven days to 15 December 2026, the searches outside Transalis\'s own name where transalis.com ranks on Google\'s first page were 4.8× the week the work began (8 to 14 June), and impressions from those searches were 2.5× (Google Search Console).',
      ],
      [
        'without interruption from 27 July to 2 December 2026, against nine named EDI providers. August means 27 July to 23 August; latest windows are 3 November to 2 December (30 days) and 26 November to 2 December (7 days).',
        'without interruption from 27 July to 16 December 2026, against nine named EDI providers. August means 27 July to 23 August; latest windows are 17 November to 16 December (30 days) and 10 to 16 December (7 days).',
      ],
      [
        'in the week of 8 June and the seven days to 1 December 2026.',
        'in the week of 8 June and the seven days to 15 December 2026.',
      ],
      [
        'and Ahrefs Domain Rating to 3 December.</p>',
        'and Ahrefs Domain Rating to 3 December; updated 17 December 2026 with Peec AI to 16 December (44 unchanged July prompts reach 29.5% 7d / 28.2% 30d, peaking at 34.1% on 11 December, and transalis.com ranks #1 by citation share on ChatGPT, Google AI Overviews and Perplexity) and Search Console to 15 December (non-branded page-one rankings 4.8×).</p>',
      ],
    ],
    'Transalis mainBody',
  );

  const faq = doc.faq.map((f, i) =>
    i === 3
      ? {
          ...f,
          answer: swap(
            f.answer,
            [
              [
                'Across all 76 currently active prompts, Transalis reads 27.3% (7d) and 27.0% (30d), also fourth of ten.',
                'Across all 76 currently active prompts, Transalis reads 29.3% over 10–16 December (third of ten, ahead of SPS Commerce) and 27.0% over 30 days.',
              ],
            ],
            'Transalis faq[3]',
          ),
        }
      : f,
  );

  patches.push({
    id,
    rev: doc._rev,
    label: 'Transalis',
    set: {
      name: 'Transalis: 3.5× AI Visibility, #1 Cited Website Across AI Search',
      result1Number: '8.5% → 29.5%',
      result1Title: 'AI visibility on the same 44 buyer prompts tracked since July, 27 Jul–23 Aug → 10–16 Dec 2026 (Peec AI)',
      result3Number: '4.8×',
      result3Title: 'Non-branded Google searches ranking on page one, week of 8 Jun → 7 days to 15 Dec 2026 (Search Console)',
      paragraphSummary: summary,
      mainBody,
      faq,
      'instruments.gscSource': 'Google Search Console · non-branded searches, 8–14 Jun 2026 → 9–15 Dec 2026 · 20 European countries left out',
      'instruments.aiSource': 'Peec AI · daily, 28 Jul – 16 Dec 2026 · 44 continuously active July prompts',
      'instruments.topicClimb.points': topicPoints,
      'instruments.topicClimb.caption':
        '8.5% from 27 July to 23 August to 28.2% over 17 Nov–16 Dec (30d) and 29.5% over 10–16 Dec (7d) on ChatGPT, Google AI Overviews and Perplexity, peaking at 34.1% on 11 December. Uses only the 44 prompts tracked unchanged from July through December.',
      'instruments.engineBeforeAfter': {
        beforeLabel: 'Aug 2026',
        afterLabel: '10–16 Dec 2026',
        caption: 'Share of answers naming Transalis, by AI assistant, on the same 44 prompts tracked unchanged since July (7d to 16 December; 30d readings are 34.8% ChatGPT, 31.3% Google AI Overviews and 18.4% Perplexity).',
        rows: [
          { _key: 'r-0', engine: 'chatgpt', before: 0.126, after: 0.351 },
          { _key: 'r-1', engine: 'googleAio', before: 0.117, after: 0.33 },
          { _key: 'r-2', engine: 'perplexity', before: 0.011, after: 0.204 },
        ],
      },
      'instruments.publishedResult': {
        caption: 'Sources: Peec AI (44 continuously active July prompts on ChatGPT, Google AI Overviews and Perplexity), Google Search Console, Ahrefs.',
        rows: [
          { _key: 'r-0', unit: 'AI visibility, same 44 July prompts, Aug → 10–16 Dec', value: '8.5% → 29.5%' },
          { _key: 'r-1', unit: 'tracked EDI providers by AI visibility (passing OpenText & Cleo; 3rd across all 76 prompts)', value: '6th → 4th of 10' },
          { _key: 'r-2', unit: 'ChatGPT answers naming Transalis, Aug → 10–16 Dec (7d; 34.8% over 30d)', value: '12.6% → 35.1%' },
          { _key: 'r-3', unit: 'Ahrefs Domain Rating, Jun → 3 Dec 2026', value: '38 → 49' },
          { _key: 'r-4', unit: 'Non-branded Google searches ranking on page one, 8–14 Jun → 7 days to 15 Dec', value: '4.8×' },
        ],
      },
    },
  });
}

/* ── 4. POND ───────────────────────────────────────────────────────── */
{
  const id = 'caseStudy-pond-ai';
  const doc = await loadReviewed(id, 'Y6PeKKlRxUj54tVRtrspvI');
  const pd = gsc.pond;

  const baseDays = Array.from({ length: 7 }, (_, i) => plus('2026-09-07', i));
  const augDays = Object.keys(pd.daily).filter((d) => d.startsWith('2026-08-'));
  const baseImp = baseDays.reduce((t, d) => t + pd.daily[d].imp, 0) / 7;
  const baseClk = baseDays.reduce((t, d) => t + pd.daily[d].clk, 0) / 7;
  const augImp = augDays.reduce((t, d) => t + pd.daily[d].imp, 0) / 31;

  const chartDays = Object.keys(pd.daily).filter((d) => d >= '2026-08-22' && d <= '2026-12-15').sort();
  const indexedPoints = chartDays.map((d) => ({
    _key: `d-${d}`,
    _type: 'object',
    date: d,
    month: monthOf(d),
    impressions: r1((pd.daily[d].imp / baseImp) * 100),
    clicks: baseClk > 0 ? Math.round((pd.daily[d].clk / baseClk) * 100) : 0,
  }));
  const roll7 = rolling(indexedPoints.map((p) => p.impressions), 7);
  assertTrendHolds(roll7, 'Pond indexedTrend', 0.999);
  const peakX = Math.round(roll7.at(-1) / 100);
  const peakAugX = Math.round(((roll7.at(-1) / 100) * baseImp) / augImp);
  const upworkPos = r1(pd.upwork_dec9_15.pos_w / pd.upwork_dec9_15.imp);
  if (peakX !== 59 || peakAugX !== 25 || upworkPos !== 7.5) {
    throw new Error(`Pond mismatch: ${peakX}× / ${peakAugX}× Aug / pos ${upworkPos}`);
  }

  const summary = swap(
    doc.paragraphSummary,
    [
      [
        "Google impressions outside Pond's own name grew 41× from the week the first page went live to the seven days to 6 November 2026.",
        "Google impressions outside Pond's own name grew 59× from the week the first page went live to the seven days to 15 December 2026.",
      ],
    ],
    'Pond summary',
  );

  const mainBody = swap(
    doc.mainBody,
    [
      [
        'the AI figures cover the first six weeks of publishing and the Google figures the first eight. AI mentions are up 2.2×, but Pond is still named in about 2% of answers. Google impressions outside Pond\'s name are up 41×',
        'the AI figures cover the first six weeks of publishing and the Google figures the first fourteen. AI mentions are up 2.2×, but Pond is still named in about 2% of answers. Google impressions outside Pond\'s name are up 59×',
      ],
      [
        '<td>Average position 8.5 (31 Oct to 6 Nov)</td><td>First on page 1 on 28 Sep; on page 1 on 16 of the 17 days from 21 Oct to 6 Nov</td>',
        '<td>Average position 7.5 (9 to 15 Dec)</td><td>First on page 1 on 28 Sep; held on page 1 into December</td>',
      ],
      [
        'Impressions from searches that don\'t contain "pond" grew 41× from the week the first new page went live (7 to 13 September) to the seven days to 6 November, and ran 17× their August daily average.',
        'Impressions from searches that don\'t contain "pond" grew 59× from the week the first new page went live (7 to 13 September) to the seven days to 15 December, and ran 25× their August daily average.',
      ],
      [
        'Updated 8 November 2026 with Search Console data to 6 November; 20 European countries left out.</p>',
        'Updated 8 November 2026 with Search Console data to 6 November; 20 European countries left out. Updated 17 December 2026 with Search Console data to 15 December (non-branded impressions reach 59× baseline and 25× August; same three queries and 20 European countries left out; AI figures keep their 16 October window).</p>',
      ],
    ],
    'Pond mainBody',
  );

  patches.push({
    id,
    rev: doc._rev,
    label: 'Pond',
    set: {
      result1Number: '59×',
      result1Title: "Google impressions per day outside Pond's name, week the first new page went live (7 to 13 Sep) to the 7 days to 15 Dec 2026",
      paragraphSummary: summary,
      mainBody,
      'instruments.gscSource':
        'Google Search Console · indexed to 7–13 Sep 2026 = 100 · to 15 Dec 2026 · three searches whose impressions ran above their search volume left out · impressions from 20 European countries whose searches jumped together on 28 Oct across many sites, with almost no clicks, left out',
      'instruments.indexedTrend.points': indexedPoints,
      'instruments.indexedTrend.caption':
        'Impressions from Google searches that don\'t contain "pond", indexed to the average day of 7 to 13 September 2026, the week the first new page went live = 100. The 7 days to 15 December ran 59× that week, and 25× the August average. Left out: searches written as AI-agent prompts, three searches whose impressions ran above their monthly search volume, and impressions from 20 European countries whose searches jumped together on 28 October across many sites, with almost no clicks. Daily to 15 Dec 2026.',
    },
  });
}

/* ── 5. TRADEMOMENTUM ──────────────────────────────────────────────── */
{
  const id = '760323db-23d1-461e-ae13-f3877d00e24e';
  const doc = await loadReviewed(id, 'sAd0qkQt4bYf5X6m0PYego');
  const tm = gsc.trademomentum.daily;

  const decDays = Object.keys(tm).filter((d) => d.startsWith('2025-12-'));
  const sepDays = Object.keys(tm).filter((d) => d.startsWith('2025-09-'));
  const decImp = decDays.reduce((t, d) => t + tm[d].noeu_imp, 0) / 31;
  const decClk = decDays.reduce((t, d) => t + tm[d].all_clk, 0) / 31;
  const sepImp = sepDays.reduce((t, d) => t + tm[d].noeu_imp, 0) / 30;
  const w0Clk = Array.from({ length: 7 }, (_, i) => plus('2025-09-01', i)).reduce((t, d) => t + tm[d].all_clk, 0);

  const winDec4 = Array.from({ length: 7 }, (_, i) => plus('2026-12-04', -i));
  const clkX = r1(winDec4.reduce((t, d) => t + tm[d].all_clk, 0) / w0Clk);
  const impSepX = Math.round(winDec4.reduce((t, d) => t + tm[d].noeu_imp, 0) / 7 / sepImp);
  if (clkX !== 13.2 || impSepX !== 141) throw new Error(`TradeMomentum mismatch: clk=${clkX} imp=${impSepX}`);

  const existingTrend = doc.instruments.indexedTrend.points;
  if (existingTrend.at(-1)?.date !== '2026-12-01') {
    throw new Error(`TradeMomentum indexedTrend ends at ${existingTrend.at(-1)?.date}, expected 2026-12-01`);
  }
  const lastKeyNum = Number(existingTrend.at(-1)._key.replace('d-', ''));
  const extraTrend = ['2026-12-02', '2026-12-03', '2026-12-04'].map((d, i) => ({
    _key: `d-${lastKeyNum + 1 + i}`,
    date: d,
    month: monthOf(d),
    impressions: Math.round((tm[d].noeu_imp / decImp) * 100),
    clicks: Math.round((tm[d].all_clk / decClk) * 100),
  }));
  const indexedPoints = [...existingTrend, ...extraTrend];
  assertTrendHolds(rolling(indexedPoints.map((p) => p.impressions), 7), 'TradeMomentum indexedTrend', 0.999);

  const summary = swap(
    doc.paragraphSummary,
    [
      [
        "TradeMomentum's Google clicks per week grew 12.0x from the week the engagement began, 1 to 7 September 2025, to the seven days to 1 December 2026, its highest seven days.",
        "TradeMomentum's Google clicks per week grew 13.2x from the week the engagement began, 1 to 7 September 2025, to the seven days to 4 December 2026, its highest seven days.",
      ],
    ],
    'TradeMomentum summary',
  );

  const mainBody = swap(
    doc.mainBody,
    [
      [
        "TradeMomentum's Google clicks per week grew 12.0x from the week the engagement began, 1 to 7 September 2025, to the seven days to 1 December 2026, its highest seven days on record.",
        "TradeMomentum's Google clicks per week grew 13.2x from the week the engagement began, 1 to 7 September 2025, to the seven days to 4 December 2026, its highest seven days on record.",
      ],
      [
        'Weekly Google clicks grew <strong>12.0x</strong> from 1 to 7 September 2025, the week the engagement began, to the seven days to 1 December 2026, the highest seven days on record (updated 3 December 2026; the complete Monday week of 9 November had reached 11.1x and the seven days to 9 November 10.5x). Impressions in the seven days to 1 December ran 141x the September 2025 low, the best seven days yet (updated 3 December 2026; impressions leave out 20 European countries whose searches jumped together on 28 October with almost no clicks).',
        'Weekly Google clicks grew <strong>13.2x</strong> from 1 to 7 September 2025, the week the engagement began, to the seven days to 4 December 2026, the highest seven days on record (updated 17 December 2026; the seven days to 1 December had reached 12.0x and the complete Monday week of 9 November 11.1x). Impressions in the seven days to 4 December ran 141x the September 2025 low, the best seven days yet (updated 17 December 2026; impressions leave out 20 European countries whose searches jumped together on 28 October with almost no clicks).',
      ],
      [
        '<tr><td>Google clicks/week</td><td>1 to 7 Sep 2025</td><td>25 Nov to 1 Dec 2026</td><td><strong>12.0x</strong></td></tr>',
        '<tr><td>Google clicks/week</td><td>1 to 7 Sep 2025</td><td>28 Nov to 4 Dec 2026</td><td><strong>13.2x</strong></td></tr>',
      ],
    ],
    'TradeMomentum mainBody',
  );

  patches.push({
    id,
    rev: doc._rev,
    label: 'TradeMomentum',
    set: {
      result1Number: '13.2x',
      result1Title: 'Google clicks per week, week of 1 Sep 2025 → 7 days to 4 Dec 2026, its highest seven days',
      paragraphSummary: summary,
      mainBody,
      'instruments.gscSource':
        'Google Search Console · indexed to Dec 2025 = 100 · to 4 Dec 2026 · impressions leave out 20 European countries',
      'instruments.indexedTrend.points': indexedPoints,
      'instruments.indexedTrend.caption':
        'Impressions per day fell by more than half between August and September 2025, before the SEO work, then rose 28× from that September low to August 2026 and 29× over 1–25 September 2026; the seven days to 4 December ran at 141×, the high so far. Daily to 4 Dec 2026, indexed to the average December day = 100. Impressions leave out 20 European countries whose searches jumped together on 28 October 2026 with almost no clicks.',
      'instruments.publishedResult': {
        ...doc.instruments.publishedResult,
        caption:
          'Impressions, December 2025 to August 2026; clicks per week, week of 1 Sep 2025 to the 7 days to 4 Dec 2026; position, September 2025 to August 2026, full months.',
        rows: [
          { _key: 'r-0', unit: 'impressions', value: '12.8x' },
          { _key: 'r-1', unit: 'clicks per week', value: '13.2x' },
        ],
      },
    },
  });
}

/* ── 6. GENIE TEACHER ──────────────────────────────────────────────── */
{
  const id = 'caseStudy-genie-teacher-organic-growth';
  const doc = await loadReviewed(id, 'VU9mKKQs3oPGags5XCtFS6');

  const wks = peecTrue.gn_wk_true;
  const wkDec7 = wks.find(([w]) => w === '2026-12-07');
  const gn82 = peec.gn_7d_82.find(([n]) => n === 'Genie Teacher');
  if (!wkDec7 || Number((wkDec7[1] * 100).toFixed(2)) !== 17.57 || r1(wkDec7[2] * 100) !== 23.1) {
    throw new Error(`Genie wk Dec 7 mismatch: ${JSON.stringify(wkDec7)}`);
  }
  if (!gn82 || r1(gn82[1] * 100) !== 18.6 || r1(gn82[2] * 100) !== 23.3) {
    throw new Error(`Genie 82p mismatch: ${JSON.stringify(gn82)}`);
  }

  const existingTopic = doc.instruments.topicClimb.points;
  if (existingTopic.at(-1)?.week !== '2026-11-09') {
    throw new Error(`Genie topicClimb ends at ${existingTopic.at(-1)?.week}, expected 2026-11-09`);
  }
  const extraWks = wks
    .filter(([w]) => w > '2026-11-09')
    .map(([w, , sov], i) => ({ _key: `pt-${existingTopic.length + i}`, week: w, value: Number(sov.toFixed(4)) }));
  const topicPoints = [...existingTopic, ...extraWks];
  // July's tiny 29-prompt spike (0.386) sits earlier in the series; verify post-August (full prompt panel) ends at peak
  assertTrendHolds(topicPoints.filter((p) => p.week >= '2026-08-24').map((p) => p.value), 'Genie topicClimb post-Aug', 0.999);

  const summary = swap(
    doc.paragraphSummary,
    [
      [
        'In AI search its visibility grew from 5.26% to 16.47% and its share of voice from 2.26% to 22.9% between the week of 25 May, a reading taken before the work began, and the week of 9 November 2026 (reaching 17.4% and 2nd of 7 brands over 26 Nov–2 Dec on the 82 prompts tracked since October), at an average mention rank of 1.0 to 2.7 since July.',
        'In AI search its visibility grew from 5.26% to 17.57% and its share of voice from 2.26% to 23.1% between the week of 25 May, a reading taken before the work began, and the week of 7 December 2026 (reaching 18.6% visibility, 23.3% share of voice and 2nd of 7 brands over 10–16 December on the 82 prompts tracked since October), at an average mention rank of 1.0 to 2.7 since July.',
      ],
    ],
    'Genie summary',
  );

  const mainBody = swap(
    doc.mainBody,
    [
      [
        'In AI search, visibility grew from 5.26% in the week of 25 May, a reading taken before the work began, to 16.47% in the week of 9 November 2026 (17.4% over 26 November to 2 December on the 82 prompts tracked since October, second of seven brands), and share of voice from 2.26% to 22.9% (Peec AI), with an average mention rank between 1.0 and 2.7 since July.',
        'In AI search, visibility grew from 5.26% in the week of 25 May, a reading taken before the work began, to 17.57% in the week of 7 December 2026 (reaching 18.6% visibility and 23.3% share of voice over 10–16 December on the 82 prompts tracked since October, second of seven brands), and share of voice from 2.26% to 23.1% (Peec AI), with an average mention rank between 1.0 and 2.7 since July.',
      ],
      [
        '<h3>AI visibility: a 28.39% peak, a base near 10%, and a climb to 16.47%</h3>',
        '<h3>AI visibility: a 28.39% peak, a base near 10%, and a climb to 17.57%</h3>',
      ],
      [
        'and <strong>16.47%</strong> in the week of 9 November (holding near 16% through late November; on the 82 prompts tracked unchanged since October, the seven days to 2 December reached <strong>17.4%</strong>, second of seven tracked brands).',
        '<strong>16.47%</strong> in the week of 9 November, <strong>17.55%</strong> in the week of 30 November and <strong>17.57%</strong> in the week of 7 December (on the 82 prompts tracked unchanged since October, the seven days to 16 December reached <strong>18.6%</strong> visibility and <strong>23.3%</strong> share of voice, second of seven tracked brands).',
      ],
      [
        '<h3>Share of voice: 2.26% to 22.9%, named near the top</h3>',
        '<h3>Share of voice: 2.26% to 23.1%, named near the top</h3>',
      ],
      [
        'to <strong>22.93%</strong> in the week of 9 November 2026 (holding above 21.5% through late November),',
        'to <strong>22.93%</strong> in the week of 9 November and <strong>23.07%</strong> in the week of 7 December 2026,',
      ],
      [
        'Updated 3 December 2026 with Search Console data to 1 December',
        'Updated 17 December 2026 with Peec AI data to 16 December (weekly share-of-voice chart extends to its new peak of 23.1% and 17.57% visibility in the complete week of 7 December; the 82 unchanged prompts reach 18.6% visibility and 23.3% share of voice over 10–16 December, second of seven; Search Console, lead and booking figures keep their peak windows). Previously updated 3 December 2026 with Search Console data to 1 December',
      ],
    ],
    'Genie mainBody',
  );

  patches.push({
    id,
    rev: doc._rev,
    label: 'Genie Teacher',
    set: {
      paragraphSummary: summary,
      mainBody,
      'instruments.aiSource': 'Peec AI · weekly to 13 Dec 2026 (10–16 Dec 7-day readout noted), 30-day window to 27 Sep 2026',
      'instruments.topicClimb.points': topicPoints,
      'instruments.topicClimb.caption':
        '2.26% to 23.1%, 25 May to 13 Dec; the 25 May reading was taken before the work began. Tracking paused 1 Jun – 13 Jul; the line bridges that gap. The prompt set grew from 29 to 85 active prompts over the period, so the later readings are the harder ones.',
      'instruments.publishedResult': {
        caption: 'Source: Peec AI, weekly readings.',
        rows: [
          {
            _key: 'r-0',
            unit: 'AI visibility, week of 25 May (before the work began) → week of 7 Dec (18.6%, 2nd of 7 over 10–16 Dec on same 82 prompts)',
            value: '5.26% → 17.57%',
          },
          { _key: 'r-1', unit: 'share of voice, week of 25 May → week of 7 Dec (23.3% over 10–16 Dec on same 82 prompts)', value: '2.26% → 23.1%' },
          { _key: 'r-2', unit: 'average mention rank since July', value: '1.0–2.7' },
        ],
      },
    },
  });
}

/* ── 7. LOUDFACE ───────────────────────────────────────────────────── */
{
  const id = 'caseStudy-loudface-aeo-case-study';
  const doc = await loadReviewed(id, 'sAd0qkQt4bYf5X6m0PZ4Ov');
  const lf = gsc.loudface.daily;

  const aprDays = Object.keys(lf).filter((d) => d.startsWith('2026-04-'));
  const aprImp = aprDays.reduce((t, d) => t + lf[d].noeu_imp, 0) / 30;
  const aprClk = aprDays.reduce((t, d) => t + lf[d].all_clk, 0) / 30;

  const winDec6 = Array.from({ length: 7 }, (_, i) => plus('2026-12-06', -i));
  const imp6X = r1(winDec6.reduce((t, d) => t + lf[d].noeu_imp, 0) / 7 / aprImp);
  if (imp6X !== 6.0) throw new Error(`LoudFace 7d to 6 Dec imp=${imp6X}, expected 6.0`);

  const existingTrend = doc.instruments.indexedTrend.points;
  if (existingTrend.at(-1)?.date !== '2026-12-01') {
    throw new Error(`LoudFace indexedTrend ends at ${existingTrend.at(-1)?.date}, expected 2026-12-01`);
  }
  const extraTrend = [];
  for (let d = '2026-12-02', idx = existingTrend.length; d <= '2026-12-06'; d = plus(d, 1), idx++) {
    extraTrend.push({
      _key: `d-${idx}`,
      date: d,
      month: monthOf(d),
      impressions: Math.round((lf[d].noeu_imp / aprImp) * 100),
      clicks: Math.round((lf[d].all_clk / aprClk) * 100),
    });
  }
  const indexedPoints = [...existingTrend, ...extraTrend];
  assertTrendHolds(rolling(indexedPoints.map((p) => p.impressions), 7), 'LoudFace indexedTrend', 0.999);

  const summary = swap(
    doc.paragraphSummary,
    [
      [
        'daily impressions reached 5.7× April in the seven days to 1 December 2026 (20 European countries left out), November clicks averaged 2.5× April, and Ahrefs Domain Rating climbed from 29 on 1 April to 40 on 3 December.',
        'daily impressions reached 6.0× April in the seven days to 6 December 2026 (20 European countries left out), November clicks averaged 2.5× April, and Ahrefs Domain Rating climbed from 29 on 1 April to 42 on 17 December.',
      ],
    ],
    'LoudFace summary',
  );

  const mainBody = swap(
    doc.mainBody,
    [
      [
        'hit <strong>5.7× in the seven days to 1 December 2026</strong>, the high so far.',
        'hit <strong>6.0× in the seven days to 6 December 2026</strong>, the high so far.',
      ],
      [
        'and climbed to <strong>40 on 3 December 2026</strong>',
        'and climbed to <strong>42 on 17 December 2026</strong>',
      ],
      [
        '<h2>Update, 3 December 2026: Google Search and Domain Rating caught up</h2>\n\n<p>In Google Search Console (final data to 1 December, leaving out 20 European countries whose impressions jumped together on 28 October with almost no clicks), daily impressions rose to 5.1× April across November and <strong>5.7× in the seven days to 1 December</strong>. Daily Google clicks reached 10.9 a day across November (2.5× April, peaking at 3.1× in the seven days to 9 November), passing our September–October 2025 level for the first time, and Ahrefs Domain Rating climbed from 29 on 1 April to <strong>40</strong> on 3 December.',
        '<h2>Update, 17 December 2026: Google Search reached 6.0× and Domain Rating hit 42</h2>\n\n<p>In Google Search Console (final data to 15 December, leaving out 20 European countries whose impressions jumped together on 28 October with almost no clicks), daily impressions rose to 5.1× April across November and <strong>6.0× in the seven days to 6 December</strong> (up from 5.7× in the seven days to 1 December). Daily Google clicks reached 10.9 a day across November (2.5× April, peaking at 3.1× in the seven days to 9 November), passing our September–October 2025 level for the first time, and Ahrefs Domain Rating climbed from 29 on 1 April to 40 on 3 December and <strong>42</strong> on 17 December.',
      ],
    ],
    'LoudFace mainBody',
  );

  patches.push({
    id,
    rev: doc._rev,
    label: 'LoudFace',
    set: {
      paragraphSummary: summary,
      mainBody,
      'instruments.gscSource':
        'Google Search Console · daily, 1 Apr – 6 Dec 2026 · indexed to Apr 2026 = 100 · impressions leave out 20 European countries whose searches jumped together on 28 Oct across many sites, with almost no clicks',
      'instruments.indexedTrend.points': indexedPoints,
      'instruments.indexedTrend.caption':
        'Impressions per day (20 European countries left out) and clicks per day (all countries), indexed to the average April 2026 day = 100. Daily impressions averaged 5.1× April across November and reached 6.0× in the seven days to 6 December 2026, the high so far (daily to 6 Dec 2026).',
      'instruments.publishedResult': {
        ...doc.instruments.publishedResult,
        rows: [
          { _key: 'r-0', unit: 'AI visibility, non-branded prompts, Apr → 18–28 Sep 2026', value: '0.13% → 21.5%' },
          { _key: 'r-1', unit: 'tracked brands, 28 Sep–8 Oct 2026, same prompts as 18–28 Sep (3rd then)', value: '2nd of 53' },
          { _key: 'r-2', unit: 'average position when named, 18–28 Sep 2026', value: '3.4' },
          { _key: 'r-3', unit: 'Google impressions per day, Apr → 7 days to 6 Dec 2026 (20 European countries left out)', value: '6.0×' },
          { _key: 'r-4', unit: 'Ahrefs Domain Rating, 1 Apr → 17 Dec 2026', value: '29 → 42' },
        ],
      },
    },
  });
}

console.log(`ALL ${patches.length} studies verified:`);
for (const p of patches) {
  const headline = p.set.result1Number || p.set.result2Number || p.set['instruments.publishedResult']?.rows?.[0]?.value || 'updated';
  console.log(`  - ${p.label} (${p.id}) -> ${headline} | fields: ${Object.keys(p.set).length}`);
}

if (!WRITE) {
  console.log('\ndry run complete; pass --write to apply all 7 patches to Sanity');
  process.exit(0);
}

const tx = client.transaction();
for (const p of patches) {
  tx.patch(p.id, (patch) => patch.ifRevisionId(p.rev).set(p.set));
}
await tx.commit();
console.log(`COMMITTED atomic transaction for all ${patches.length} studies`);
