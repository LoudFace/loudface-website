/**
 * The /apply qualification rule and the Lead sent to Meta (lib/apply-qualify.ts, lib/meta-capi.ts). Run with
 * `npm run test:apply`. Nothing here reaches the network. A wrong rule books calls Arnel turned away or turns away
 * companies he wants; a wrong hash sends Meta a Lead it cannot match to anyone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  REVENUE_BANDS, applyPath, checkApplication, isApplyVertical, isValidEmail, isValidEventId, isValidName, normalizePhone, normalizeWebsite, qualifies,
} from '../apply-qualify';
import { buildLeadEvent } from '../meta-capi';
import { buildApplyLeadBlocks, notifySlackOfApplyLead } from '../slack-notify';
import applyContent from '../../data/content/apply.json';
import applySaasContent from '../../data/content/apply-saas.json';
import applyLegalContent from '../../data/content/apply-legal.json';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const good = { revenue: '250k_500k', website: 'yourcompany.com', name: 'Sam Lee', email: 'Sam@YourCompany.com' };

test('under $50K a month is turned away; $50K and up qualifies', () => {
  assert.equal(qualifies('under_50k'), false);
  assert.equal(qualifies('50k_100k'), true);
  for (const id of ['100k_250k', '250k_500k', '500k_1m', '1m_plus']) assert.equal(qualifies(id), true, id);
  assert.equal(qualifies('anything else'), false);
  assert.equal(qualifies(undefined), false);
});

test('every band has its label in apply.json, in the same order', () => {
  assert.equal(applyContent.card.revenue.options.length, REVENUE_BANDS.length);
  assert.deepEqual(applyContent.card.revenue.options.map((o) => o.label), ['Under $50K', '$50K-$100K', '$100K-$250K', '$250K-$500K', '$500K-$1M', '$1M+']);
});

test('the SaaS and law-firm pages show the same bands as /apply, so the shared rule reads them right', () => {
  for (const c of [applySaasContent, applyLegalContent]) {
    assert.deepEqual(c.card.revenue.options.map((o) => o.label), applyContent.card.revenue.options.map((o) => o.label));
  }
});

test('three campaigns, each on its own page; anything else is not a vertical', () => {
  assert.deepEqual(['info', 'saas', 'legal'].map(applyPath as (v: string) => string), ['/apply', '/apply/saas', '/apply/legal']);
  for (const v of ['info', 'saas', 'legal']) assert.equal(isApplyVertical(v), true, v);
  for (const v of ['coaching', '', undefined, 3]) assert.equal(isApplyVertical(v), false, String(v));
});

test('the server refuses an unqualified band before reading anything else', () => {
  assert.deepEqual(checkApplication({ ...good, revenue: 'under_50k' }), { ok: false, reason: 'not_qualified' });
  assert.deepEqual(checkApplication({ ...good, revenue: 'nope' }), { ok: false, reason: 'revenue' });
});

test('a full application comes back normalised', () => {
  const r = checkApplication(good);
  assert.ok(r.ok);
  assert.deepEqual(r.answers, { revenue: '250k_500k', website: 'https://yourcompany.com', name: 'Sam Lee', email: 'sam@yourcompany.com' });
});

test('websites: bare domains, www and paths are fine; junk is not', () => {
  assert.equal(normalizeWebsite('https://www.YourCompany.com/about/'), 'https://yourcompany.com/about');
  assert.equal(normalizeWebsite('sub.example.co.uk'), 'https://sub.example.co.uk');
  for (const bad of ['', 'not a site', 'localhost', 'ftp://x.com', 'https://user:pw@x.com', 'javascript:alert(1)', 'x']) assert.equal(normalizeWebsite(bad), null, bad);
});

test('names, emails and phones', () => {
  assert.ok(isValidName('Sam Lee'));
  assert.ok(!isValidName(' '));
  assert.ok(!isValidName('12'));
  assert.ok(isValidEmail('sam@yourcompany.com'));
  for (const bad of ['sam', 'sam@', 'sam@company', 'a b@c.com']) assert.ok(!isValidEmail(bad), bad);
  assert.equal(normalizePhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(normalizePhone('415 555 0134'), null, 'a country code is required');
  assert.equal(normalizePhone('+1 555'), null, 'too short');
  assert.equal(normalizePhone('+1 415 555 0134 ext 2'), null, 'letters are refused');
});

test('event ids', () => {
  assert.ok(isValidEventId('apply_0f8c1f2e-6a3b-4f61-9b7e-2d1c5a9e8b10'));
  assert.ok(!isValidEventId('cal_booking_x'));
  assert.ok(!isValidEventId('apply_<script>'));
});

test('the Lead carries hashes only, the shared event id, and the test code when set', () => {
  const body = buildLeadEvent({
    eventId: 'apply_abc12345', eventTime: 1_800_000_000.7, email: ' Sam@YourCompany.com ', phone: '+1 (415) 555-0134', name: 'Sam Van Lee',
    fbp: 'fb.1.1.2', fbc: 'fb.1.1.abc', clientIp: '203.0.113.9', userAgent: 'UA',
  }, 'TEST123');
  const e = body.data[0];
  assert.equal(e.event_name, 'Lead');
  assert.equal(e.event_id, 'apply_abc12345');
  assert.equal(e.event_time, 1_800_000_000);
  assert.equal(e.action_source, 'website');
  assert.equal(e.event_source_url, 'https://www.loudface.co/apply');
  assert.equal(e.user_data.em, sha('sam@yourcompany.com'));
  assert.equal(e.user_data.ph, sha('14155550134'));
  assert.equal(e.user_data.fn, sha('sam'));
  assert.equal(e.user_data.ln, sha('van lee'));
  assert.equal(e.user_data.fbp, 'fb.1.1.2');
  assert.equal(e.user_data.fbc, 'fb.1.1.abc');
  assert.equal(body.test_event_code, 'TEST123');
  const raw = JSON.stringify(body);
  for (const plain of ['sam@yourcompany.com', 'Sam', '4155550134']) assert.ok(!raw.includes(plain), `no plain ${plain}`);
});

test('no test code, no test_event_code; no cookies, no fbp/fbc keys', () => {
  const body = buildLeadEvent({ eventId: 'apply_abc12345', eventTime: 1, email: 'a@b.co', phone: '+14155550134', name: 'A' });
  assert.equal('test_event_code' in body, false);
  assert.deepEqual(Object.keys(body.data[0].user_data).sort(), ['em', 'fn', 'ph']);
});

test('a booking lands on /apply/booked with nothing about the visitor in the address', async () => {
  const { readFile } = await import('node:fs/promises');
  const card = await readFile(new URL('../../app/apply-v11/ApplyCard.tsx', import.meta.url), 'utf8');
  const pushes = [...card.matchAll(/router\.push\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(pushes, ["'/apply/booked'"]);
  const page = await readFile(new URL('../../app/(site)/apply/booked/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /robots: \{ index: false, follow: false \}/);
});

test('the Lead names the apply page it came from, and /apply when none is given', () => {
  const legal = buildLeadEvent({ eventId: 'apply_abc12345', eventTime: 1, email: 'a@b.co', name: 'A', sourceUrl: 'https://www.loudface.co/apply/legal' });
  assert.equal(legal.data[0].event_source_url, 'https://www.loudface.co/apply/legal');
  const plain = buildLeadEvent({ eventId: 'apply_abc12345', eventTime: 1, email: 'a@b.co', name: 'A' });
  assert.equal(plain.data[0].event_source_url, 'https://www.loudface.co/apply');
});

test('notifySlackOfApplyLead alerts Slack with qualified applicant details, skips @loudface.co, and POST /api/apply wires it with unconditional PostHog', async () => {
  const blocks = buildApplyLeadBlocks({
    name: 'Sam Lee',
    email: 'sam@yourcompany.com',
    website: 'https://yourcompany.com',
    revenue: '250k_500k',
    vertical: 'saas',
    country: 'de',
    utm: { utm_source: 'meta_ads', utm_medium: 'paid-social' },
  });
  const raw = JSON.stringify(blocks);
  assert.match(raw, /Sam Lee/);
  assert.match(raw, /sam@yourcompany\.com/);
  assert.match(raw, /https:\/\/yourcompany\.com/);
  assert.match(raw, /\$250K–\$500K\/mo/);
  assert.match(raw, /\/apply\/saas/);
  assert.match(raw, /<https:\/\/yourcompany\.com\/\|yourcompany\.com>/);
  assert.match(raw, /Germany/);
  assert.match(raw, /Came from meta_ads, paid-social/);

  const prevWebhook = process.env.SLACK_LEADS_WEBHOOK_URL;
  const prevFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: string }> = [];
  process.env.SLACK_LEADS_WEBHOOK_URL = 'https://hooks.slack.com/services/T/B/APPLY';
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body ?? '') });
    return new Response('ok', { status: 200 });
  }) as typeof globalThis.fetch;

  try {
    const internalSent = await notifySlackOfApplyLead({
      name: 'Arnel',
      email: 'arnel@loudface.co',
      website: 'https://loudface.co',
      revenue: '1m_plus',
      vertical: 'info',
    });
    assert.equal(internalSent, false);
    assert.equal(calls.length, 0, 'internal @loudface.co apply test must never post to Slack');

    const externalSent = await notifySlackOfApplyLead({
      name: 'Sam Lee',
      email: 'sam@yourcompany.com',
      website: 'https://yourcompany.com',
      revenue: '100k_250k',
      vertical: 'legal',
      utm: { utm_campaign: 'law_q4' },
    });
    assert.equal(externalSent, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://hooks.slack.com/services/T/B/APPLY');
    assert.match(calls[0].body, /sam@yourcompany\.com/);
    assert.match(calls[0].body, /\/apply\/legal/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWebhook === undefined) delete process.env.SLACK_LEADS_WEBHOOK_URL;
    else process.env.SLACK_LEADS_WEBHOOK_URL = prevWebhook;
  }

  const { readFile } = await import('node:fs/promises');
  const routeSrc = await readFile(new URL('../../app/api/apply/route.ts', import.meta.url), 'utf8');
  assert.match(routeSrc, /notifySlackOfApplyLead\(/);
  assert.doesNotMatch(routeSrc, /isTrackingAllowedServer/, 'apply_submitted carries no PII and must not be gated by cookie consent');
});
