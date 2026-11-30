/**
 * The Slack-approved Schedule event (lib/meta-approval.ts). Run with `npm run test:meta-approval`. Nothing here
 * reaches the network. A wrong signature check lets anyone send conversions to Meta; a wrong hash sends Meta data
 * it cannot match; a button value over Slack's 2,000 characters makes the whole card fail to post.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { approvalBlocks, bookingPhone, buildScheduleEvent, isMetaAdBooking, parsePrepared, prepareSchedule, sendApprovedSchedule, verifySlackSignature } from '../meta-approval';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');

test('hashes normalised email, phone digits and both name parts', () => {
  const p = prepareSchedule({ bookingUid: 'abc', bookedAt: 1_800_000_000.9, email: ' Pat@Example.COM ', phone: '+1 (415) 555-0100', name: 'Pat Van Dyke' });
  assert.equal(p.id, 'cal_booking_abc');
  assert.equal(p.t, 1_800_000_000);
  assert.equal(p.em, sha('pat@example.com'));
  assert.equal(p.ph, sha('14155550100'));
  assert.equal(p.fn, sha('pat'));
  assert.equal(p.ln, sha('van dyke'));
});

test('leaves out what the booking did not give', () => {
  const p = prepareSchedule({ bookingUid: 'x', bookedAt: 1, email: 'a@b.co' });
  assert.deepEqual(Object.keys(p).sort(), ['em', 'id', 't']);
});

test('the button value round-trips and stays under Slack limits', () => {
  const p = prepareSchedule({ bookingUid: 'u'.repeat(30), bookedAt: 1, email: 'a@b.co', phone: '123', name: 'A B', fbp: 'fb.1.1700000000000.1234567890', fbc: 'fb.1.1700000000000.' + 'x'.repeat(200) });
  const blocks = approvalBlocks({ name: 'A B' }, p);
  const actions = blocks.find((b) => b.type === 'actions') as { elements: { value?: string }[] };
  const value = actions.elements[0].value!;
  assert.ok(value.length < 2000, `value is ${value.length} characters`);
  assert.deepEqual(parsePrepared(value), p);
});

test('refuses a value that is not a prepared booking event', () => {
  for (const v of ['', 'nope', '{}', '{"id":"other","t":1}', '{"id":"cal_booking_x","t":"soon"}']) assert.equal(parsePrepared(v), undefined, v);
});

test('sendApprovedSchedule sends calls booked 8-14 days earlier using qualification event_time while preserving match data', async () => {
  const prevPixel = process.env.META_PIXEL_ID;
  const prevToken = process.env.META_CAPI_ACCESS_TOKEN;
  const prevTestCode = process.env.META_CAPI_TEST_EVENT_CODE;
  const prevFetch = globalThis.fetch;

  process.env.META_PIXEL_ID = '987654321';
  process.env.META_CAPI_ACCESS_TOKEN = 'test-capi-token';
  delete process.env.META_CAPI_TEST_EVENT_CODE;

  const sentBodies: Array<{ data: Array<{ event_name: string; event_time: number; event_id: string; event_source_url: string; user_data: Record<string, string> }> }> = [];
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    sentBodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  }) as typeof globalThis.fetch;

  try {
    const qualificationTime = 1_800_000_000;
    const booked11DaysEarlier = qualificationTime - 11 * 24 * 60 * 60;
    const prepared = prepareSchedule({
      bookingUid: 'far_out_11d',
      bookedAt: booked11DaysEarlier,
      email: 'Buyer@Acme.com',
      phone: '+1 (415) 555-0199',
      name: 'Pat Van Dyke',
      fbp: 'fb.1.1700000000000.1234',
      fbc: 'fb.1.1700000000000.click123',
      userAgent: 'Mozilla/5.0 Test',
      clientIp: '203.0.113.7',
      sourceUrl: 'https://www.loudface.co/apply/legal',
    });

    const result = await sendApprovedSchedule(prepared, qualificationTime);
    assert.deepEqual(result, { ok: true, received: 1 });
    assert.equal(sentBodies.length, 1);

    const ev = sentBodies[0].data[0];
    assert.equal(ev.event_name, 'Schedule');
    assert.equal(ev.event_id, 'cal_booking_far_out_11d');
    assert.equal(ev.event_time, qualificationTime, 'event_time must be qualification time, not 11-day-old bookedAt');
    assert.equal(ev.event_source_url, 'https://www.loudface.co/apply/legal');
    assert.equal(ev.user_data.fbc, 'fb.1.1700000000000.click123');
    assert.equal(ev.user_data.fbp, 'fb.1.1700000000000.1234');
    assert.equal(ev.user_data.em, sha('buyer@acme.com'));
    assert.equal(ev.user_data.ph, sha('14155550199'));
    assert.equal(ev.user_data.fn, sha('pat'));
    assert.equal(ev.user_data.ln, sha('van dyke'));
    assert.equal(ev.user_data.client_user_agent, 'Mozilla/5.0 Test');
    assert.equal(ev.user_data.client_ip_address, '203.0.113.7');

    // Slack approval card no longer advertises a false 7-day booking cutoff.
    const cardJson = JSON.stringify(approvalBlocks({ name: 'Pat Van Dyke' }, prepared));
    assert.doesNotMatch(cardJson, /7 days/i);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevPixel === undefined) delete process.env.META_PIXEL_ID; else process.env.META_PIXEL_ID = prevPixel;
    if (prevToken === undefined) delete process.env.META_CAPI_ACCESS_TOKEN; else process.env.META_CAPI_ACCESS_TOKEN = prevToken;
    if (prevTestCode === undefined) delete process.env.META_CAPI_TEST_EVENT_CODE; else process.env.META_CAPI_TEST_EVENT_CODE = prevTestCode;
  }
});

test('accepts only a fresh request signed with the secret', () => {
  const secret = 'test-secret';
  const body = 'payload=%7B%7D';
  const now = 1_800_000_000;
  const sign = (ts: number, b = body, s = secret) => `v0=${createHmac('sha256', s).update(`v0:${ts}:${b}`).digest('hex')}`;
  assert.equal(verifySlackSignature(body, String(now), sign(now), secret, now), true);
  assert.equal(verifySlackSignature(body, String(now), sign(now, body, 'other'), secret, now), false);
  assert.equal(verifySlackSignature(body + 'x', String(now), sign(now), secret, now), false);
  assert.equal(verifySlackSignature(body, String(now - 301), sign(now - 301), secret, now), false);
  assert.equal(verifySlackSignature(body, null, sign(now), secret, now), false);
  assert.equal(verifySlackSignature(body, String(now), null, secret, now), false);
});

test('the Schedule event carries the booker\'s browser, IP and page, which Meta requires on website events', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const p = prepareSchedule({ bookingUid: 'b1', bookedAt: 1_800_000_000, email: 'a@b.co', fbc: 'fb.1.1.abc', userAgent: ua, clientIp: '203.0.113.7', sourceUrl: 'https://www.loudface.co/apply/legal' });
  const body = buildScheduleEvent(parsePrepared(JSON.stringify(p))!);
  const event = body.data[0];
  assert.equal(event.event_source_url, 'https://www.loudface.co/apply/legal');
  assert.equal(event.user_data.client_user_agent, ua);
  assert.equal(event.user_data.client_ip_address, '203.0.113.7');
  assert.equal(event.user_data.em, sha('a@b.co'));
  assert.equal(event.user_data.fbc, 'fb.1.1.abc');
  // The short keys never reach Meta under their own names.
  for (const key of ['ua', 'ip', 'src', 'id', 't']) assert.equal(key in event.user_data, false, key);
  assert.equal('test_event_code' in body, false);
});

test('a foreign page or a value that is not an IP stays out of the Schedule event', () => {
  const p = prepareSchedule({ bookingUid: 'b2', bookedAt: 1, email: 'a@b.co', clientIp: '<script>', sourceUrl: 'https://evil.example/apply' });
  assert.equal(p.ip, undefined);
  assert.equal(p.src, undefined);
  assert.equal(buildScheduleEvent(p).data[0].event_source_url, 'https://www.loudface.co/contact');
});

test('a full /apply booking still fits in the Slack button', () => {
  const p = prepareSchedule({ bookingUid: 'u'.repeat(30), bookedAt: 1, email: 'a@b.co', phone: '123', name: 'A B', fbp: 'fb.1.1700000000000.1234567890', fbc: 'fb.1.1700000000000.' + 'x'.repeat(200), userAgent: 'x'.repeat(500), clientIp: '2001:0db8:85a3:0000:0000:8a2e:0370:7334', sourceUrl: 'https://www.loudface.co/apply/saas' });
  assert.ok(JSON.stringify(p).length < 2000, String(JSON.stringify(p).length));
});

test('only bookings from a Meta ad get an approval card, including common UTM variants', () => {
  // Organic website intro calls: no card.
  assert.equal(isMetaAdBooking({ eventTypeId: 529903, eventTypeSlug: 'loudface-intro-call', utmSource: 'website', utmMedium: 'embed' }), false);
  assert.equal(isMetaAdBooking({ eventTypeId: 529903 }), false);
  assert.equal(isMetaAdBooking({}), false);
  assert.equal(isMetaAdBooking({ eventTypeId: 529903, fbc: '  ' }), false);
  assert.equal(isMetaAdBooking({ eventTypeId: 529903, utmSource: 'google', utmMedium: 'organic' }), false);
  assert.equal(isMetaAdBooking({ eventTypeId: 529903, utmSource: 'linkedin', utmMedium: 'social' }), false);
  assert.equal(isMetaAdBooking({ eventTypeId: 529903, utmSource: 'facebook_organic', utmMedium: 'organic' }), false);

  // The ads' apply call, booked only from the /apply pages, even with the card's default website tags.
  assert.equal(isMetaAdBooking({ eventTypeId: 7718812, utmSource: 'website', utmMedium: 'apply' }), true);
  assert.equal(isMetaAdBooking({ eventTypeSlug: 'loudface-intro-call-apply' }), true);

  // A Meta click id or Meta/paid UTM variants (hyphen, underscore, suffix, whitespace) on the website intro call.
  assert.equal(isMetaAdBooking({ eventTypeId: 529903, fbc: 'fb.1.1700000000000.abc' }), true);
  for (const utmSource of ['Instagram', 'facebook', 'fb_ads', 'meta_ads', 'meta-ads', 'facebook_ads', 'ig_ads', 'facebook.com', ' instagram_paid ', 'fb']) {
    assert.equal(isMetaAdBooking({ eventTypeId: 529903, utmSource }), true, `utmSource=${utmSource}`);
  }
  for (const utmMedium of ['paid', 'paid_social', 'paid-social', 'paidsocial', 'social-paid', 'social_paid', 'cpc', 'ppc', 'cpm', 'meta-ads', ' meta_ads ']) {
    assert.equal(isMetaAdBooking({ eventTypeId: 529903, utmMedium }), true, `utmMedium=${utmMedium}`);
  }
});

test('reads the phone from the field Cal.com texts, then the plain phone field', () => {
  assert.equal(bookingPhone({ smsReminderNumber: { value: '+14155550100' }, attendeePhoneNumber: { value: '+14155550199' } }), '+14155550100');
  assert.equal(bookingPhone({ attendeePhoneNumber: { value: ' +14155550199 ' } }), '+14155550199');
  assert.equal(bookingPhone({ smsReminderNumber: { value: '' } }), undefined);
  assert.equal(bookingPhone(undefined), undefined);
});

test('the texted phone field is not repeated among the answers', () => {
  const p = prepareSchedule({ bookingUid: 'abc', bookedAt: 1, email: 'a@b.co' });
  const text = JSON.stringify(approvalBlocks({ name: 'A B', phone: '+14155550100', answers: { smsReminderNumber: '+14155550100', 'Monthly revenue': '$100K+' } }, p));
  assert.equal(text.split('+14155550100').length - 1, 1);
  assert.match(text, /Monthly revenue/);
});
