import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GIVE_UP_MINUTES,
  checksPerAccountPerDay,
  ipBucket,
  normaliseEmail,
  normaliseSite,
  orderedFindings,
  parseJobReport,
  publicCheck,
  safeHref,
  settled,
  type Check,
} from '../site-check/model';

const finding = (over: Record<string, unknown> = {}) => ({
  kind: 'broken_link', severity: 'medium', title: 'A link answers 404', page_url: 'https://acme.com/about', element: 'Docs',
  target_url: 'https://acme.com/docs', found_by: 'crawl', http_status: 404, evidence: '/docs answered 404 twice', device: null,
  screenshot_url: null, ...over,
});
const finished = (findings: unknown[]) => ({
  check_id: 'abcdefgh12345678', status: 'finished', site: 'https://acme.com/', pages_checked: 49, pages_drawn: 49,
  links_checked: 1240, targets_left_out: 0, page_limit_reached: false, site_pushed_back: false, drawing_complete: true,
  findings, seconds: 480.2,
});

test('a typed site becomes an https address, and anything that is not a website is refused', () => {
  assert.equal(normaliseSite(' acme.com '), 'https://acme.com/');
  assert.equal(normaliseSite('http://acme.com/pricing'), 'http://acme.com/pricing');
  assert.equal(normaliseSite('javascript:alert(1)'), null);
  assert.equal(normaliseSite('ftp://acme.com'), null);
  assert.equal(normaliseSite('https://user:pw@acme.com'), null);
  assert.equal(normaliseSite('localhost'), null);
  assert.equal(normaliseSite(''), null);
  assert.equal(normaliseSite(42), null);
});

test('an email is lower-cased and must look like one', () => {
  assert.equal(normaliseEmail(' Jane@Acme.com '), 'jane@acme.com');
  assert.equal(normaliseEmail('jane'), null);
});

test('the job’s finished report is read field by field', () => {
  const report = parseJobReport(finished([finding({ severity: 'high', title: 'Dead button', screenshot_url: 'https://x.supabase.co/a.jpg' })]));
  assert.equal(report.status, 'finished');
  if (report.status !== 'finished') return;
  assert.equal(report.result.pages_checked, 49);
  assert.equal(report.result.findings[0].severity, 'high');
  assert.equal(report.result.findings[0].screenshot_url, 'https://x.supabase.co/a.jpg');
});

test('Zapier’s reviewer account gets 50 API checks a day; everyone else, and its typed web-form email, get 1', () => {
  assert.equal(checksPerAccountPerDay('api', 'integration-testing@zapier.com'), 50);
  assert.equal(checksPerAccountPerDay('web', 'integration-testing@zapier.com'), 1);
  assert.equal(checksPerAccountPerDay('api', 'jane@acme.com'), 1);
});

test('a report the job could not have sent is refused, not stored', () => {
  assert.throws(() => parseJobReport({ status: 'finished' }), /check_id/);
  assert.throws(() => parseJobReport({ check_id: 'x', status: 'running' }), /status/);
  assert.throws(() => parseJobReport(finished([finding({ severity: 'urgent' })])), /severity/);
  assert.throws(() => parseJobReport({ ...finished([]), pages_checked: null }), /count/);
  assert.throws(() => parseJobReport({ check_id: 'x', status: 'failed' }), /reason/);
  assert.deepEqual(parseJobReport({ check_id: 'x', status: 'failed', reason: 'not a public website' }), { checkId: 'x', status: 'failed', reason: 'not a public website' });
});

const base = { id: 'abcdefgh12345678', accountId: 'acct', site: 'https://acme.com/', source: 'api' as const, createdAt: '2026-12-10T09:00:00.000Z' };

test('the API shows pictures through the website, never the storage host', () => {
  const report = parseJobReport(finished([finding(), finding({ screenshot_url: 'https://spine.supabase.co/storage/v1/object/sign/x?token=t' })]));
  if (report.status !== 'finished') throw new Error('expected finished');
  const check: Check = { ...base, status: 'finished', finishedAt: '2026-12-10T09:10:00.000Z', result: report.result };
  const out = publicCheck(check) as { findings: { screenshot_url: string | null }[]; problems: number; report_url: string };
  assert.equal(out.problems, 2);
  assert.equal(out.findings[0].screenshot_url, null);
  assert.equal(out.findings[1].screenshot_url, 'https://www.loudface.co/api/site-check/shot/abcdefgh12345678/1');
  assert.doesNotMatch(JSON.stringify(out), /supabase|acct/);
  assert.equal(out.report_url, 'https://www.loudface.co/site-check/r/abcdefgh12345678');
});

test('a running check that never reported back is shown as failed after the give-up time', () => {
  const running: Check = { ...base, status: 'running' };
  const created = Date.parse(base.createdAt);
  assert.equal(settled(running, created + 5 * 60_000).status, 'running');
  assert.equal(settled(running, created + (GIVE_UP_MINUTES + 1) * 60_000).status, 'failed');
});

test('problems read high first, and within a severity those with a picture first, keeping their index', () => {
  const list = [finding({ title: 'm' }), finding({ title: 'h', severity: 'high' }), finding({ title: 'm-shot', screenshot_url: 'https://x.supabase.co/p.jpg' }), finding({ title: 'l', severity: 'low' })];
  const report = parseJobReport(finished(list));
  if (report.status !== 'finished') throw new Error('expected finished');
  assert.deepEqual(orderedFindings(report.result.findings).map((x) => [x.finding.title, x.index]), [['h', 1], ['m-shot', 2], ['m', 0], ['l', 3]]);
});

test('only an http(s) address from a checked site becomes a link', () => {
  assert.equal(safeHref('https://acme.com/a'), 'https://acme.com/a');
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('not a url'), null);
  assert.equal(safeHref(null), null);
});

test('an IPv6 address counts as its /56 network, an IPv4 address as itself', () => {
  assert.equal(ipBucket('1.2.3.4'), '1.2.3.4');
  assert.equal(ipBucket('::FFFF:1.2.3.4'), '1.2.3.4');
  assert.equal(ipBucket('1.2.3.4:5678'), '1.2.3.4');
  assert.equal(ipBucket('2001:db8:1:2aff::1'), '2001:db8:1:2a00::/56');
  assert.equal(ipBucket('2001:db8::1'), '2001:db8:0:0::/56');
  assert.equal(ipBucket('::1'), '0:0:0:0::/56');
});
