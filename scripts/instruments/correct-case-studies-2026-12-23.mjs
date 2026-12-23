/**
 * Corrections to the 23 Dec 2026 refresh, from its independent review.
 *
 *   Stock Donator - rankings and impressions beat last December; clicks do not (0.9× the same week of 2025), so clicks
 *                   are no longer offered beside the claim that the season does not explain the growth.
 *   TradeMomentum - one start date. The client's Slack channel shows the SEO kickoff in late August 2025 and the first
 *                   article on 9 Sep 2025, so "December 2025, the first month" and "since early 2026" were wrong. Also
 *                   prints the later click readings beside the 13.2x high.
 *
 *   op run --env-file=... -- node scripts/instruments/correct-case-studies-2026-12-23.mjs --gsc <gq.json> [--write]
 */
import { createClient } from '@sanity/client';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args[args.indexOf('--gsc') + 1];
if (!args.includes('--gsc') || !file) throw new Error('--gsc <file> is required');
const gsc = JSON.parse(readFileSync(file, 'utf8'));
const token = process.env.SANITY_API_TOKEN;
if (!token) throw new Error('SANITY_API_TOKEN missing');
const client = createClient({ projectId: 'xjjjqhgt', dataset: 'production', apiVersion: '2025-03-29', token, useCdn: false });

const swap = (text, pairs) => pairs.reduce((out, [from, to]) => {
  const n = out.split(from).length - 1;
  if (n !== 1) throw new Error(`expected 1 match, found ${n} for "${from.slice(0, 90)}"`);
  return out.replace(from, () => to);
}, text);
const eq = (label, got, want) => {
  if (got.toFixed(1) !== want) throw new Error(`${label}: data says ${got.toFixed(1)}, expected ${want}`);
};
const clicks = (rows, from, to) => rows.filter(([d]) => d >= from && d <= to).reduce((t, r) => t + r[2], 0);
eq('Stock Donator clicks YoY', clicks(gsc['sdd.now'], '2026-12-15', '2026-12-21') / clicks(gsc['sdd.y'], '2025-12-15', '2025-12-21'), '0.9');
const base = clicks(gsc['tmd.all'], '2025-09-01', '2025-09-07');
eq('TradeMomentum November', (clicks(gsc['tmd.all'], '2026-11-01', '2026-11-30') / 30) * 7 / base, '9.9');
eq('TradeMomentum to 21 Dec', clicks(gsc['tmd.all'], '2026-12-15', '2026-12-21') / base, '6.0');

const load = async (id) => {
  const doc = await client.getDocument(id);
  if (!doc) throw new Error(`missing ${id}`);
  if (await client.getDocument(`drafts.${id}`)) throw new Error(`${id}: unpublished draft exists`);
  return doc;
};
const sd = await load('caseStudy-stock-donator-organic-growth');
const tm = await load('760323db-23d1-461e-ae13-f3877d00e24e');
const patches = [
  { doc: sd, set: {
    mainBody: swap(sd.mainBody, [
      ['The year-over-year column rules out seasonality as the main driver:', 'For rankings and impressions, the year-over-year column rules out seasonality as the main driver:'],
      [", peaking at 5.4× on 21 December, while site-wide weekly Google clicks climbed 3.3× over the week before launch (2.5× October's weekly average).", ', peaking at 5.4× on 21 December. Google clicks also rise every December, so we do not count them as proof.'],
    ]),
    faq: sd.faq.map((f) => f._key === 'faq-2' ? { ...f, answer: `${f.answer} Google clicks also rise every December, so we do not count them as proof.` } : f),
  } },
  { doc: tm, set: {
    result2Title: 'Google impressions per day, Aug 2025 (last full month before the first article) → Nov 2026',
    paragraphSummary: swap(tm.paragraphSummary, [['the last full month before the work,', 'the last full month before the first article went live,']]),
    mainBody: swap(tm.mainBody, [
      ['the last full month before the work began, and the average', 'the last full month before the first article went live, and the average'],
      ['<td>Aug 2025, the last full month before the work</td>', '<td>Aug 2025, the last full month before the first article</td>'],
      ['the complete Monday week of 9 November 11.1x).', 'the complete Monday week of 9 November 11.1x). Clicks averaged 9.9x across November, and the seven days to 21 December ran at 6.0x.'],
      ['Comparing December 2025, the first month of the engagement, against', 'Comparing December 2025, three months after the first article, against'],
      ['ongoing since early 2026.', 'ongoing since September 2025.'],
    ]),
    'instruments.indexedTrend.caption': swap(tm.instruments.indexedTrend.caption, [['between August and September 2025, before the SEO work, then rose', 'between August and September 2025, then rose']]),
  } },
];
for (const { doc, set } of patches) console.log(doc._id, Object.keys(set).join(', '));
if (!args.includes('--write')) {
  console.log('dry run; pass --write to publish');
  process.exit(0);
}
const tx = client.transaction();
for (const { doc, set } of patches) tx.patch(doc._id, (p) => p.ifRevisionId(doc._rev).set(set));
await tx.commit();
for (const { doc, set } of patches) {
  if ((await client.getDocument(doc._id)).mainBody !== set.mainBody) throw new Error(`${doc._id} did not save`);
}
console.log('published and read back');
