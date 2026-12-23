/**
 * Cal.com embed UTM preservation, Meta CAPI Bearer auth & match fields, and Slack #new-leads phone surfacing.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { buildCalBookingConfig, extractCalWebhookUtm } from '../cal-attribution';
import { isMetaAdBooking } from '../meta-approval';
import { sendMetaScheduleEvent } from '../meta-capi';
import { buildLeadBlocks, notifySlackOfLead } from '../slack-notify';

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
    assert.match(raw, /Came from facebook, paid_social/);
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

  it('shows each fact once, and never lets an answer ping a channel', () => {
    const [card] = buildLeadBlocks({
      event: 'call_booked',
      name: '<!channel> Jane',
      email: 'jane@acme.com',
      startTime: '2026-12-29T15:00:00Z',
      timeZone: 'America/New_York',
      answers: {
        'Your Name': '<!channel> Jane', email_address: 'jane@acme.com', 'Work email': 'jane@other.com', utm_source: 'google',
        'What do you need?': `<!channel> <https://evil.test|click> ${'long answer '.repeat(10)}`,
      },
      utm: { utm_source: 'google' },
    }) as { title: unknown; child_blocks: unknown[] }[];
    assert.deepEqual(card.title, { type: 'plain_text', text: '<!channel> Jane booked a call', emoji: false }, 'plain text cannot ping');
    const inside = JSON.stringify(card.child_blocks);
    assert.doesNotMatch(inside, /<!channel>|<https:\/\/evil/);
    assert.doesNotMatch(inside, /Your Name|email_address|utm_source/);
    assert.match(inside, /\*Work email\*\\njane@other\.com/, 'a different answer is kept');
    assert.match(inside, /For them: Tue.? 10:00, America\/New York/);
    assert.ok(card.child_blocks.length <= 10, 'Slack refuses a card with more than ten blocks');
  });

  it('posts the words of a card Slack will not draw, so a lead is never lost', async () => {
    const previous = { url: process.env.SLACK_LEADS_WEBHOOK_URL, fetch: globalThis.fetch, error: console.error };
    const sent: { text: string; blocks?: unknown }[] = [];
    process.env.SLACK_LEADS_WEBHOOK_URL = 'https://hooks.slack.com/services/T/B/LEAD';
    console.error = () => {};
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return sent.length === 1 ? new Response('invalid_blocks', { status: 400 }) : new Response('ok');
    }) as typeof fetch;
    try {
      await notifySlackOfLead({ event: 'call_booked', name: 'Jane <Doe>', email: 'jane@acme.com', phone: '+14155550199', bookingUid: 'b1' });
    } finally {
      globalThis.fetch = previous.fetch;
      console.error = previous.error;
      if (previous.url === undefined) delete process.env.SLACK_LEADS_WEBHOOK_URL;
      else process.env.SLACK_LEADS_WEBHOOK_URL = previous.url;
    }
    assert.equal(sent.length, 2);
    assert.equal(sent[1].blocks, undefined);
    assert.match(sent[1].text, /<https:\/\/app\.cal\.com\/booking\/b1\|Open the booking>/);
    assert.match(sent[1].text, /Jane &lt;Doe&gt; booked a call, jane@acme\.com, \+14155550199/);
  });

  it('wires extractCalWebhookUtm into /api/webhooks/cal/route.ts', () => {
    const routeSrc = readFileSync(new URL('../../app/api/webhooks/cal/route.ts', import.meta.url), 'utf8');
    assert.match(routeSrc, /extractCalWebhookUtm\(/);
  });
});

it('sends only allowlisted booking attribution to both PostHog calls', async () => {
  const client = { identify: (data: unknown) => calls.push(data), capture: (data: unknown) => calls.push(data),
    shutdown: async () => {} };
  const calls: unknown[] = [];
  const localRequire = createRequire(import.meta.url);
  const id = localRequire.resolve('../posthog-server');
  const previous = localRequire.cache[id];
  const secret = process.env.CAL_WEBHOOK_SECRET;
  const route = localRequire.resolve('../../app/api/webhooks/cal/route');
  const previousRoute = localRequire.cache[route];
  try {
    localRequire.cache[id] = { exports: { getPostHogServer: () => client } } as NodeModule;
    process.env.CAL_WEBHOOK_SECRET = 'test-only';
    const { POST } = localRequire(route) as typeof import('../../app/api/webhooks/cal/route');
    const metadata = { first_touch_source: ' chatgpt ', first_touch_channel: 'ai',
      first_touch_referrer: 'chatgpt.com', first_touch_path: '/blog?email=private', notes: 'private' };
    for (const [key, label, value, expected] of [
      ['ai_prompt', undefined, '  Best AEO agencies 2025-2026?  ', 'Best AEO agencies 2025-2026?'],
      ['ai_prompt', undefined, '2025-2026 12-month SEO plan', '2025-2026 12-month SEO plan'],
      ['generated', 'If you found us via AI or search, what did you ask?', 'x'.repeat(210), 'x'.repeat(200)],
      ['other', 'What did you ask your last agency to do?', 'private', undefined],
      ['ai_prompt', 'Phone', 'private', undefined],
      ['ai_prompt', undefined, 'private@example.org', undefined],
      ['ai_prompt', undefined, '+1 415 555 0123', undefined],
      ['ai_prompt', undefined, 'Call +1 415\u2011555\u20110199', undefined],
      ['aiPrompt', undefined, 'private', undefined],
    ]) {
      calls.length = 0;
      const body = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: {
        attendees: [{ email: 'buyer@example.org' }], metadata,
        responses: { source: { value: 'Google' }, notes: { value: 'private' }, budget: { value: 'private' },
          phone: { value: 'private' }, [key!]: { label, value } },
      } });
      const response = await POST(new Request('https://www.loudface.co/api/webhooks/cal', {
        method: 'POST', body, headers: { 'x-cal-signature-256': createHmac('sha256', 'test-only').update(body).digest('hex') },
      }));
      assert.equal(response.status, 200);
      assert.equal(calls.length, 2);
      assert.match(JSON.stringify(calls), /call_booked/);
      assert.doesNotMatch(JSON.stringify(calls), /private|415 555/);
      const [identifyCall, captureCall] = calls as Array<{ properties: Record<string, unknown> }>;
      // Person identify writes first-touch attribution via $set_once so rebookings never overwrite it.
      const setProps = identifyCall.properties.$set as Record<string, unknown>;
      const setOnceProps = identifyCall.properties.$set_once as Record<string, unknown>;
      assert.equal(setProps.lead_source, 'Google');
      assert.equal(setOnceProps.ai_prompt, expected);
      assert.equal(setOnceProps.first_touch_source, 'chatgpt');
      assert.equal(setOnceProps.first_touch_channel, 'ai');
      assert.equal(setOnceProps.first_touch_referrer, 'chatgpt.com');
      assert.equal(setOnceProps.first_touch_path, '/blog');
      // Capture event carries both lead_source and first-touch properties directly.
      assert.equal(captureCall.properties.ai_prompt, expected);
      assert.equal(captureCall.properties.lead_source, 'Google');
      assert.equal(captureCall.properties.first_touch_source, 'chatgpt');
      assert.equal(captureCall.properties.first_touch_channel, 'ai');
      assert.equal(captureCall.properties.first_touch_referrer, 'chatgpt.com');
      assert.equal(captureCall.properties.first_touch_path, '/blog');
    }
  } finally {
    if (previous) localRequire.cache[id] = previous; else delete localRequire.cache[id];
    if (previousRoute) localRequire.cache[route] = previousRoute; else delete localRequire.cache[route];
    if (secret === undefined) delete process.env.CAL_WEBHOOK_SECRET; else process.env.CAL_WEBHOOK_SECRET = secret;
  }
});
