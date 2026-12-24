import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  buildPartnerRecord,
  normalizePartnerUrl,
  validatePartnerApplication,
} from '../partner-apply';
import { POST } from '../../app/api/partner-apply/route';

const VALID_BODY = {
  fullName: 'Jane Smith',
  email: 'Jane@Agency.co',
  linkedin: 'linkedin.com/in/janesmith',
  website: 'agency.co/portfolio',
  industry: ['B2B Product'],
  acv: '$10K - $50K',
  socialPromo: 'Yes',
  webinar: 'Maybe',
};

describe('normalizePartnerUrl', () => {
  it('prepends https:// to scheme-less URLs so the CRM stores a working link', () => {
    assert.equal(normalizePartnerUrl('linkedin.com/in/yourname'), 'https://linkedin.com/in/yourname');
    assert.equal(normalizePartnerUrl('www.agency.co/work'), 'https://www.agency.co/work');
    assert.equal(normalizePartnerUrl('https://linkedin.com/in/yourname'), 'https://linkedin.com/in/yourname');
    assert.equal(normalizePartnerUrl('http://example.com/a'), 'http://example.com/a');
  });

  it('rejects non-http schemes, credentials, and malformed hosts', () => {
    for (const bad of ['', 'not-a-url', 'javascript:alert(1)', 'ftp://example.com', 'https://user:pw@example.com', 'foo bar.com']) {
      assert.equal(normalizePartnerUrl(bad), null, bad);
    }
  });
});

describe('validatePartnerApplication + CRM record', () => {
  it('normalizes scheme-less LinkedIn and website URLs before writing to the CRM', () => {
    const result = validatePartnerApplication(VALID_BODY);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.submission.linkedin, 'https://linkedin.com/in/janesmith');
    assert.equal(result.submission.website, 'https://agency.co/portfolio');

    const { id, ...record } = buildPartnerRecord(result.submission, new Date('2026-12-24T09:00:00Z'));
    assert.match(String(id), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.deepEqual(record, {
      name: 'Jane Smith',
      status: 'NEW',
      appliedAt: '2026-12-24T09:00:00.000Z',
      email: { primaryEmail: 'jane@agency.co' },
      linkedin: { primaryLinkUrl: 'https://linkedin.com/in/janesmith', primaryLinkLabel: 'LinkedIn' },
      website: { primaryLinkUrl: 'https://agency.co/portfolio', primaryLinkLabel: 'Website' },
      industry: ['B2B_PRODUCT'],
      clientValue: 'USD_10K_50K',
      socialPromo: 'YES',
      webinar: 'MAYBE',
    });
  });

  const recordFor = (change: Record<string, unknown>) => {
    const result = validatePartnerApplication({ ...VALID_BODY, ...change });
    assert.ok(result.ok);
    return buildPartnerRecord(result.submission, new Date());
  };

  it('gives one address one record, however it is typed', () => {
    assert.equal(recordFor({ email: ' JANE@agency.co ' }).id, recordFor({ fullName: 'Someone Else' }).id);
    assert.notEqual(recordFor({ email: 'john@agency.co' }).id, recordFor({}).id);
  });

  it('keeps our own tests out of the list of people waiting', () => {
    assert.equal(recordFor({ email: 'arnel+sitecheck@loudface.co' }).status, 'TEST');
  });

  it('maps every answer the form offers, and clears skipped ones', () => {
    for (const acv of ['$100 - $1K', '$1K - $5K', '$5K - $10K', '$10K - $50K', '$50K+']) {
      assert.match(String(recordFor({ acv }).clientValue), /^USD_/);
    }
    const skipped = recordFor({ website: '', socialPromo: null, webinar: null });
    assert.deepEqual(skipped.website, { primaryLinkUrl: '', primaryLinkLabel: '' });
    assert.equal(skipped.socialPromo, null);
    assert.equal(skipped.webinar, null);
  });

  it('rejects malformed LinkedIn URLs with a clear validation message', () => {
    const result = validatePartnerApplication({ ...VALID_BODY, linkedin: 'not a url' });
    assert.equal(result.ok, false);
  });
});

describe('POST /api/partner-apply failure handling', () => {
  it('returns HTTP 500 and logs RECOVERY when CRM_TWENTY_API_KEY is missing', async () => {
    const prevKey = process.env.CRM_TWENTY_API_KEY;
    delete process.env.CRM_TWENTY_API_KEY;
    const errors: unknown[][] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args);
    };
    try {
      const req = new NextRequest('https://www.loudface.co/api/partner-apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(VALID_BODY),
      });
      const res = await POST(req);
      assert.equal(res.status, 500);
      const json = (await res.json()) as { success: boolean; message: string };
      assert.equal(json.success, false);
      assert.ok(
        errors.some((args) => String(args[0]).includes('[partner-apply] RECOVERY')),
        'expected structured RECOVERY log line',
      );
    } finally {
      console.error = origError;
      if (prevKey !== undefined) process.env.CRM_TWENTY_API_KEY = prevKey;
    }
  });

  it('returns HTTP 500 (not fake 200) and logs RECOVERY when the CRM rejects the write', async () => {
    const prevKey = process.env.CRM_TWENTY_API_KEY;
    process.env.CRM_TWENTY_API_KEY = 'test-crm-key';
    const origFetch = globalThis.fetch;
    const origError = console.error;
    const errors: unknown[][] = [];
    const sentBodies: unknown[] = [];

    console.error = (...args: unknown[]) => {
      errors.push(args);
    };
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      sentBodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ message: 'validation_error' }), { status: 400 });
    }) as typeof fetch;

    try {
      const req = new NextRequest('https://www.loudface.co/api/partner-apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(VALID_BODY),
      });
      const res = await POST(req);
      assert.equal(res.status, 500);
      assert.equal(sentBodies.length, 1, '4xx CRM error must not retry');
      const sent = sentBodies[0] as { linkedin: { primaryLinkUrl: string } };
      assert.equal(sent.linkedin.primaryLinkUrl, 'https://linkedin.com/in/janesmith');
      assert.ok(
        errors.some((args) => String(args[0]).includes('[partner-apply] RECOVERY')),
        'expected structured RECOVERY log line on CRM failure',
      );
    } finally {
      globalThis.fetch = origFetch;
      console.error = origError;
      if (prevKey === undefined) delete process.env.CRM_TWENTY_API_KEY;
      else process.env.CRM_TWENTY_API_KEY = prevKey;
    }
  });

  it('says received only when the CRM returns the saved record', async () => {
    const prevKey = process.env.CRM_TWENTY_API_KEY;
    process.env.CRM_TWENTY_API_KEY = 'test-crm-key';
    const origFetch = globalThis.fetch;
    const origError = console.error;
    console.error = () => {};
    const apply = async (answer: (record: { id: string }) => Response) => {
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) =>
        answer(JSON.parse(String(init?.body)))) as typeof fetch;
      const req = new NextRequest('https://www.loudface.co/api/partner-apply', {
        method: 'POST',
        body: JSON.stringify(VALID_BODY),
      });
      return (await POST(req)).status;
    };
    try {
      assert.equal(await apply(({ id }) => Response.json({ data: { createPartnerApplication: { id } } }, { status: 201 })), 200);
      assert.equal(await apply(() => new Response('<html>Sign in</html>')), 500);
      assert.equal(await apply(() => Response.json({})), 500);
    } finally {
      globalThis.fetch = origFetch;
      console.error = origError;
      if (prevKey === undefined) delete process.env.CRM_TWENTY_API_KEY;
      else process.env.CRM_TWENTY_API_KEY = prevKey;
    }
  });

  it('tells #new-leads once an application is saved, never about our own tests, and survives a Slack outage', async () => {
    const saved = { key: process.env.CRM_TWENTY_API_KEY, hook: process.env.SLACK_LEADS_WEBHOOK_URL };
    process.env.CRM_TWENTY_API_KEY = 'test-crm-key';
    process.env.SLACK_LEADS_WEBHOOK_URL = 'https://hooks.slack.com/services/T/B/PARTNER';
    const origFetch = globalThis.fetch;
    const origError = console.error;
    console.error = () => {};
    let cards: string[] = [];
    let crmUp = true;
    let slackUp = true;
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = String(init?.body);
      if (String(url).startsWith('https://hooks.slack.com/')) {
        cards.push(body);
        if (!slackUp) throw new Error('Slack is down');
        return new Response('ok');
      }
      if (!crmUp) return new Response('no', { status: 400 });
      return Response.json({ data: { createPartnerApplication: { id: JSON.parse(body).id } } }, { status: 201 });
    }) as typeof fetch;
    const apply = async (change: Record<string, unknown> = {}) => {
      cards = [];
      const body = JSON.stringify({ ...VALID_BODY, ...change });
      return (await POST(new NextRequest('https://www.loudface.co/api/partner-apply', { method: 'POST', body }))).status;
    };
    try {
      assert.equal(await apply({ fullName: 'Jane <!channel> Smith' }), 200);
      assert.equal(cards.length, 1);
      assert.match(cards[0], /applied to the partner program/);
      assert.match(cards[0], /jane@agency\.co/);
      assert.doesNotMatch(JSON.parse(cards[0]).text, /<!channel>/);
      assert.equal(await apply({ email: 'arnel+sitecheck@loudface.co' }), 200);
      assert.equal(cards.length, 0);
      slackUp = false;
      assert.equal(await apply(), 200);
      crmUp = false;
      assert.equal(await apply(), 500);
      assert.equal(cards.length, 0);
    } finally {
      globalThis.fetch = origFetch;
      console.error = origError;
      if (saved.key === undefined) delete process.env.CRM_TWENTY_API_KEY;
      else process.env.CRM_TWENTY_API_KEY = saved.key;
      if (saved.hook === undefined) delete process.env.SLACK_LEADS_WEBHOOK_URL;
      else process.env.SLACK_LEADS_WEBHOOK_URL = saved.hook;
    }
  });
});
