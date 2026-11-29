/**
 * Cal.com embed UTM preservation, Meta CAPI Bearer auth & match fields, and Slack #new-leads phone surfacing.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildCalBookingConfig, extractCalWebhookUtm } from '../cal-attribution';
import { isMetaAdBooking } from '../meta-approval';
import { sendMetaScheduleEvent } from '../meta-capi';
import { buildLeadBlocks } from '../slack-notify';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');

describe('Cal.com embed metadata[utm_*] -> webhook attribution round-trip', () => {
  it('preserves paid-ad UTMs without fbclid/_fbc through payload.metadata so isMetaAdBooking matches', () => {
    const config = buildCalBookingConfig({
      defaults: {
        utm_source: 'website',
        utm_medium: 'embed',
        utm_campaign: 'intro_call',
        utm_content: '/pricing',
      },
      search: '?utm_source=facebook&utm_medium=paid_social&utm_campaign=retarget&utm_term=saas',
    });

    // Simulate Cal.com stripping top-level utm_* and forwarding only metadata[...] keys.
    const metadata: Record<string, string> = {};
    for (const [k, v] of Object.entries(config)) {
      const m = k.match(/^metadata\[(.+)\]$/);
      if (m) metadata[m[1]] = v;
    }

    const utm = extractCalWebhookUtm({ metadata });
    assert.deepEqual(utm, {
      utm_source: 'facebook',
      utm_medium: 'paid_social',
      utm_campaign: 'retarget',
      utm_content: '/pricing',
      utm_term: 'saas',
    });

    assert.equal(
      isMetaAdBooking({
        eventTypeId: 529903,
        eventTypeSlug: 'loudface-intro-call',
        utmSource: utm.utm_source,
        utmMedium: utm.utm_medium,
      }),
      true,
    );
  });

  it('prefers tracking over responses over metadata and ignores blank values', () => {
    const utm = extractCalWebhookUtm({
      tracking: { utm_source: 'google', utm_medium: '   ' },
      responses: { utm_medium: { value: 'cpc' }, utm_campaign: { value: '' } },
      metadata: { utm_source: 'website', utm_medium: 'embed', utm_campaign: 'brand' },
    });
    assert.deepEqual(utm, { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'brand' });
  });
});

describe('sendMetaScheduleEvent (non-approval CAPI)', () => {
  it('sends access token via Authorization Bearer header (never query string) with full match fields', async () => {
    const prevPixel = process.env.META_PIXEL_ID;
    const prevToken = process.env.META_CAPI_ACCESS_TOKEN;
    const prevTestCode = process.env.META_CAPI_TEST_EVENT_CODE;
    const prevFetch = globalThis.fetch;

    process.env.META_PIXEL_ID = '123456789';
    process.env.META_CAPI_ACCESS_TOKEN = 'secret-capi-token-test';
    delete process.env.META_CAPI_TEST_EVENT_CODE;

    const calls: Array<{ url: string; init: RequestInit }> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    }) as typeof globalThis.fetch;

    try {
      await sendMetaScheduleEvent({
        bookingUid: 'bk_99',
        email: 'Buyer@Acme.com',
        phone: '+1 (415) 555-0199',
        name: 'Jane Doe',
        eventTime: 1_800_000_000,
        fbp: 'fb.1.1.111',
        fbc: 'fb.1.1.222',
        userAgent: 'Mozilla/5.0 TestAgent',
        clientIp: '203.0.113.42',
        sourceUrl: 'https://www.loudface.co/apply/saas',
      });

      assert.equal(calls.length, 1);
      const { url, init } = calls[0];
      assert.equal(url, 'https://graph.facebook.com/v25.0/123456789/events');
      assert.ok(!url.includes('access_token'), 'access token must never appear in URL query string');

      const headers = init.headers as Record<string, string>;
      assert.equal(headers.Authorization, 'Bearer secret-capi-token-test');

      const payload = JSON.parse(String(init.body)) as {
        data: Array<{
          event_name: string;
          event_id: string;
          event_source_url: string;
          user_data: Record<string, string>;
        }>;
      };
      const ev = payload.data[0];
      assert.equal(ev.event_name, 'Schedule');
      assert.equal(ev.event_id, 'cal_booking_bk_99');
      assert.equal(ev.event_source_url, 'https://www.loudface.co/apply/saas');
      assert.equal(ev.user_data.em, sha('buyer@acme.com'));
      assert.equal(ev.user_data.ph, sha('14155550199'));
      assert.equal(ev.user_data.fn, sha('jane'));
      assert.equal(ev.user_data.ln, sha('doe'));
      assert.equal(ev.user_data.client_user_agent, 'Mozilla/5.0 TestAgent');
      assert.equal(ev.user_data.client_ip_address, '203.0.113.42');
    } finally {
      globalThis.fetch = prevFetch;
      if (prevPixel === undefined) delete process.env.META_PIXEL_ID; else process.env.META_PIXEL_ID = prevPixel;
      if (prevToken === undefined) delete process.env.META_CAPI_ACCESS_TOKEN; else process.env.META_CAPI_ACCESS_TOKEN = prevToken;
      if (prevTestCode === undefined) delete process.env.META_CAPI_TEST_EVENT_CODE; else process.env.META_CAPI_TEST_EVENT_CODE = prevTestCode;
    }
  });
});

describe('Slack #new-leads phone surfacing & Cal webhook wiring', () => {
  it('renders attendee phone once in primary fields and suppresses duplicate smsReminderNumber / attendeePhoneNumber answers', () => {
    const blocks = buildLeadBlocks({
      event: 'call_booked',
      name: 'Jane Doe',
      email: 'jane@acme.com',
      phone: '+14155550199',
      eventTitle: 'Intro call',
      answers: {
        attendeePhoneNumber: '+14155550199',
        smsReminderNumber: '+14155550199',
        'Company name': 'Acme',
      },
      utm: { utm_source: 'facebook', utm_medium: 'paid_social' },
    });
    const raw = JSON.stringify(blocks);
    assert.match(raw, /\*Phone\*\\n\+14155550199/);
    assert.equal(raw.split('+14155550199').length - 1, 1, 'phone must appear exactly once');
    assert.match(raw, /\*Company name\*\\nAcme/);
    assert.match(raw, /utm_source: `facebook`/);
  });

  it('recovers phone from answers when phone prop is omitted', () => {
    const blocks = buildLeadBlocks({
      event: 'call_booked',
      name: 'Jane Doe',
      email: 'jane@acme.com',
      answers: { attendeePhoneNumber: '+442079460958' },
    });
    const raw = JSON.stringify(blocks);
    assert.match(raw, /\*Phone\*\\n\+442079460958/);
    assert.equal(raw.split('+442079460958').length - 1, 1);
  });

  it('wires extractCalWebhookUtm into /api/webhooks/cal/route.ts', () => {
    const routeSrc = readFileSync(new URL('../../app/api/webhooks/cal/route.ts', import.meta.url), 'utf8');
    assert.match(routeSrc, /extractCalWebhookUtm\(/);
  });
});
