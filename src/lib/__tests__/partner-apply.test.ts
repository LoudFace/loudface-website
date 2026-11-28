import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  buildPartnerNotionProperties,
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
  it('prepends https:// to scheme-less URLs so Notion accepts them', () => {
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

describe('validatePartnerApplication + Notion payload', () => {
  it('normalizes scheme-less LinkedIn and website URLs before writing to Notion', () => {
    const result = validatePartnerApplication(VALID_BODY);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.submission.linkedin, 'https://linkedin.com/in/janesmith');
    assert.equal(result.submission.website, 'https://agency.co/portfolio');

    const props = buildPartnerNotionProperties(result.submission);
    assert.deepEqual(props['LinkedIn Profile'], { url: 'https://linkedin.com/in/janesmith' });
    assert.deepEqual(props['Website / Portfolio'], { url: 'https://agency.co/portfolio' });
  });

  it('rejects malformed LinkedIn URLs with a clear validation message', () => {
    const result = validatePartnerApplication({ ...VALID_BODY, linkedin: 'not a url' });
    assert.equal(result.ok, false);
  });
});

describe('POST /api/partner-apply failure handling', () => {
  it('returns HTTP 502 and logs RECOVERY when NOTION_API_KEY is missing', async () => {
    const prevKey = process.env.NOTION_API_KEY;
    delete process.env.NOTION_API_KEY;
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
      assert.equal(res.status, 502);
      const json = (await res.json()) as { success: boolean; message: string };
      assert.equal(json.success, false);
      assert.ok(
        errors.some((args) => String(args[0]).includes('[partner-apply] RECOVERY')),
        'expected structured RECOVERY log line',
      );
    } finally {
      console.error = origError;
      if (prevKey !== undefined) process.env.NOTION_API_KEY = prevKey;
    }
  });

  it('returns HTTP 502 (not fake 200) and logs RECOVERY when Notion rejects the write', async () => {
    const prevKey = process.env.NOTION_API_KEY;
    process.env.NOTION_API_KEY = 'test-notion-key';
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
      assert.equal(res.status, 502);
      assert.equal(sentBodies.length, 1, '4xx Notion error must not retry');
      const sent = sentBodies[0] as { properties: Record<string, { url?: string }> };
      assert.equal(sent.properties['LinkedIn Profile'].url, 'https://linkedin.com/in/janesmith');
      assert.ok(
        errors.some((args) => String(args[0]).includes('[partner-apply] RECOVERY')),
        'expected structured RECOVERY log line on Notion failure',
      );
    } finally {
      globalThis.fetch = origFetch;
      console.error = origError;
      if (prevKey === undefined) delete process.env.NOTION_API_KEY;
      else process.env.NOTION_API_KEY = prevKey;
    }
  });
});
