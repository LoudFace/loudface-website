/**
 * When the pre-call emails go out (lib/booked-call-sequence.ts) and what they say
 * (lib/booked-call-sequence-emails.ts). Run with `npm run test:booked-call-sequence`. Nothing here
 * reaches the network. A wrong plan emails a lead at 3am, twice, or after their call.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  idempotencyKeyFor,
  isSequenceLive,
  leadFor,
  nurtureSentKeyFor,
  planFor,
  runSequence,
  toLeadBooking,
  verticalOf,
  type LeadBooking,
  type SequenceSentStore,
} from '../booked-call-sequence';
import { GET as runSequenceCronGet } from '../../app/api/cron/booked-call-sequence/route';
import { SEQUENCE_EMAILS, quotesFor, type RenderedEmail } from '../booked-call-sequence-emails';
import { emailTemplate, PAID_ADS_SENTENCES } from '../booked-call-email';

// The first Meta lead: booked Tue 3 Nov 15:51 Los Angeles, call Sat 14 Nov 09:30.
const josh: LeadBooking = {
  uid: 'u1', email: 'josh@example.com', name: 'Josh', startTime: '2026-11-14T17:30:00.000Z',
  timeZone: 'America/Los_Angeles', bookedAt: '2026-11-03T23:51:26.610Z',
  company: 'https://accidentaldefenders.com', src: 'https://www.loudface.co/apply/legal',
  joinUrl: 'https://meet.google.com/abc-defg-hij',
};
const la = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);

test('an 11-day booking gets all five emails, nurture on weekday mornings', () => {
  const plan = planFor(josh, new Date(josh.bookedAt));
  assert.deepEqual(plan.map((s) => `${s.n} ${la(s.sendAt)}`), [
    '2 Wed 4, 09:00', '3 Mon 9, 09:00', '4 Thu 12, 09:00', '5 Fri 13, 09:30', '6 Sat 14, 08:30',
  ]);
});

test('a booking made before the switch-on starts its plan at the switch-on', () => {
  const plan = planFor(josh, new Date('2026-11-05T06:00:00Z'));
  assert.equal(la(plan[0].sendAt), 'Thu 5, 09:00');
});

test('a call tomorrow still gets all three nurture emails, spread over the waking afternoon', () => {
  const b = { ...josh, bookedAt: '2026-11-13T20:00:00Z' }; // Fri 12:00 for Sat 09:30
  assert.deepEqual(planFor(b, new Date(b.bookedAt)).map((s) => `${s.n} ${la(s.sendAt)}`), [
    '2 Fri 13, 14:00', '3 Fri 13, 16:30', '4 Fri 13, 19:00', '6 Sat 14, 08:30',
  ]);
  const email4 = planFor(b, new Date(b.bookedAt)).find((s) => s.n === 4)!;
  assert.equal(la(email4.until), 'Fri 13, 20:00', 'email 4 window must close at 20:00 local, never past midnight');
});

test('a weekend booking for Monday morning still gets all three nurture emails', () => {
  const weekend: LeadBooking = {
    ...josh,
    bookedAt: '2026-11-14T18:00:00Z', // Sat 10:00 LA
    startTime: '2026-11-16T17:30:00Z', // Mon 09:30 LA
  };
  const plan = planFor(weekend, new Date(weekend.bookedAt));
  assert.deepEqual(plan.map((s) => s.n), [2, 3, 4, 5, 6]);
  for (const s of plan.filter((p) => p.n <= 4)) {
    assert.ok(s.until > s.sendAt);
  }
});

test('a call three days out spreads 2, 3 and 4 before the day-before reminder', () => {
  const b = { ...josh, bookedAt: '2026-11-11T16:00:00Z' }; // Wed 08:00 for Sat 09:30
  assert.deepEqual(planFor(b, new Date(b.bookedAt)).map((s) => `${s.n} ${la(s.sendAt)}`), [
    '2 Wed 11, 10:00', '3 Thu 12, 09:00', '4 Thu 12, 19:00', '5 Fri 13, 09:30', '6 Sat 14, 08:30',
  ]);
});

test('a call three hours out gets the one-hour reminder only, and one six hours out gets email 2 as well', () => {
  const three = { ...josh, bookedAt: '2026-11-14T14:30:00Z' }; // Sat 06:30 for 09:30
  assert.deepEqual(planFor(three, new Date(three.bookedAt)).map((s) => s.n), [6]);
  const six = { ...josh, startTime: '2026-11-14T23:00:00Z', bookedAt: '2026-11-14T17:00:00Z' }; // Sat 09:00 for 15:00
  assert.deepEqual(planFor(six, new Date(six.bookedAt)).map((s) => `${s.n} ${la(s.sendAt)}`), ['2 Sat 14, 11:00', '6 Sat 14, 14:00']);
});

test('at any booking lead time, nurture stays 08:00-19:00, windows close <= 20:00 same day, and nothing overlaps', () => {
  const partsLA = (d: Date) => {
    const p = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
    }).formatToParts(d);
    const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
    return { y: get('year'), m: get('month'), d: get('day'), h: get('hour'), min: get('minute') };
  };
  for (let ahead = 3; ahead <= 24 * 12; ahead += 1) {
    const b = { ...josh, bookedAt: new Date(new Date(josh.startTime).getTime() - ahead * 3_600_000).toISOString() };
    const plan = planFor(b, new Date(b.bookedAt));
    const times = [new Date(b.bookedAt), ...plan.map((s) => s.sendAt)];
    for (let i = 1; i < times.length; i++) {
      assert.ok(times[i].getTime() - times[i - 1].getTime() >= 2 * 3_600_000 - 1, `${ahead}h ahead: emails closer than 2h`);
    }
    for (let i = 0; i < plan.length; i++) {
      assert.ok(plan[i].until > plan[i].sendAt, `${ahead}h ahead: empty window for ${plan[i].n}`);
      if (plan[i + 1]) assert.ok(plan[i].until < plan[i + 1].sendAt, `${ahead}h ahead: overlapping windows for ${plan[i].n}`);
      if (plan[i].n <= 4) {
        const s = partsLA(plan[i].sendAt);
        const u = partsLA(plan[i].until);
        assert.ok(s.h >= 8 && s.h <= 19, `${ahead}h ahead: email ${plan[i].n} sendAt at ${s.h}:${s.min}`);
        assert.equal(`${u.y}-${u.m}-${u.d}`, `${s.y}-${s.m}-${s.d}`, `${ahead}h ahead: email ${plan[i].n} until crossed midnight`);
        assert.ok(u.h < 20 || (u.h === 20 && u.min === 0), `${ahead}h ahead: email ${plan[i].n} until past 20:00 (${u.h}:${u.min})`);
      }
    }
  }
});

test('an email sent on the call day or the day before says today or tomorrow, never "on Saturday"', () => {
  const sameDay = leadFor(josh, new Date('2026-11-14T15:00:00Z'))!; // Sat 07:00 LA
  const dayBefore = leadFor(josh, new Date('2026-11-13T22:00:00Z'))!; // Fri 14:00 LA
  assert.equal(SEQUENCE_EMAILS[2](sameDay).subject, "Who you're meeting today");
  assert.equal(SEQUENCE_EMAILS[2](dayBefore).subject, "Who you're meeting tomorrow");
  assert.match(SEQUENCE_EMAILS[3](sameDay).text, /Josh, before our call, here's/);
  assert.match(SEQUENCE_EMAILS[4](dayBefore).text, /See you tomorrow at 09:30/);
  assert.equal(SEQUENCE_EMAILS[2](leadFor(josh, new Date(josh.bookedAt))!).subject, "Who you're meeting on Saturday");
});

test('runSequence anchors callIs and rendered copy to step.sendAt across midnight and skips already-sent keys via sentStore', async () => {
  // Email 5 for josh runs Fri 13 09:30 LA to Sat 14 05:30 LA (crosses midnight LA at 08:00 UTC).
  // Checking lead.callIs directly AND rendering callIs-sensitive copy (email2) guarantees that
  // reverting runSequence to leadFor(b, now) fails immediately (now flips callIs from 'tomorrow' to 'today').
  const rendered: Array<{ tick: string; key: string; callIs: string; subject: string; email: RenderedEmail }> = [];
  const beforeMidnight = new Date('2026-11-14T07:50:00Z'); // Fri 23:50 LA (call is tomorrow)
  const afterMidnight = new Date('2026-11-14T08:10:00Z');  // Sat 00:10 LA (call is today on tick clock!)

  const emptyStore: SequenceSentStore = { has: async () => false, mark: async () => {} };
  for (const [label, tick] of [['before', beforeMidnight], ['after', afterMidnight]] as const) {
    await runSequence(tick, {
      live: true,
      since: null,
      fetchBookings: async () => [josh],
      sentStore: emptyStore,
      sendEmail: async (b, n, lead) => {
        rendered.push({
          tick: label,
          key: idempotencyKeyFor(b.uid, n),
          callIs: lead.callIs,
          subject: SEQUENCE_EMAILS[2](lead).subject,
          email: SEQUENCE_EMAILS[n](lead),
        });
        return false; // simulate transient error so both ticks render
      },
    });
  }
  assert.equal(rendered.length, 2);
  assert.equal(rendered[0].key, rendered[1].key);
  assert.equal(rendered[0].callIs, 'tomorrow');
  assert.equal(rendered[1].callIs, 'tomorrow', 'post-midnight retry must stay anchored to step.sendAt, not tick now');
  assert.equal(rendered[0].subject, rendered[1].subject);
  assert.equal(rendered[0].email.subject, rendered[1].email.subject);
  assert.equal(rendered[0].email.html, rendered[1].email.html);
  assert.equal(rendered[0].email.text, rendered[1].email.text);

  // Now verify sentStore prevents duplicate Resend POSTs across ticks in the same window.
  const sentKeys = new Set<string>();
  const store: SequenceSentStore = {
    has: async (k) => sentKeys.has(k),
    mark: async (k) => { sentKeys.add(k); },
  };
  let calls = 0;
  const first = await runSequence(beforeMidnight, {
    live: true, since: null, fetchBookings: async () => [josh], sentStore: store,
    sendEmail: async () => { calls++; return true; },
  });
  const second = await runSequence(afterMidnight, {
    live: true, since: null, fetchBookings: async () => [josh], sentStore: store,
    sendEmail: async () => { calls++; return true; },
  });
  assert.equal(calls, 1);
  assert.deepEqual(first.sent, ['u1#5']);
  assert.deepEqual(second.sent, []);
  assert.deepEqual(second.alreadySent, ['u1#5']);
});

test('a moved call still plans nurture emails and only skips steps already sent for the lead or prior booking', async () => {
  const moved: LeadBooking = { ...josh, uid: 'u2', rescheduledFromUid: 'u1' };
  const plan = planFor(moved, new Date(moved.bookedAt));
  assert.deepEqual(plan.map((s) => s.n), [2, 3, 4, 5, 6]);

  // Case 1: Rescheduled minutes after booking — nothing sent for u1, so email 2 still goes out on u2.
  const sentKeys = new Set<string>();
  const store: SequenceSentStore = {
    has: async (k) => sentKeys.has(k),
    mark: async (k) => { sentKeys.add(k); },
  };
  const step2Tick = new Date(plan.find((s) => s.n === 2)!.sendAt.getTime() + 60_000);
  const step3Tick = new Date(plan.find((s) => s.n === 3)!.sendAt.getTime() + 60_000);
  const step4Tick = new Date(plan.find((s) => s.n === 4)!.sendAt.getTime() + 60_000);
  const step5Tick = new Date(plan.find((s) => s.n === 5)!.sendAt.getTime() + 60_000);

  const sentFresh: string[] = [];
  const freshRes = await runSequence(step2Tick, {
    live: true, since: null, fetchBookings: async () => [moved], sentStore: store,
    sendEmail: async (b, n) => { sentFresh.push(`${b.uid}#${n}`); return true; },
  });
  assert.deepEqual(freshRes.sent, ['u2#2']);
  assert.ok(sentKeys.has(nurtureSentKeyFor(moved.email, 2)), 'sending nurture step must mark lead-scoped dedupe key');

  // Case 2: Second reschedule (u2 -> u3) — email 2 was already sent on u2, so u3 skips step 2 but still sends 3, 4, and fresh reminder 5.
  const movedAgain: LeadBooking = { ...josh, uid: 'u3', rescheduledFromUid: 'u2' };
  const skipStep2 = await runSequence(step2Tick, {
    live: true, since: null, fetchBookings: async () => [movedAgain], sentStore: store,
    sendEmail: async () => { throw new Error('must not resend email 2'); },
  });
  assert.deepEqual(skipStep2.alreadySent, ['u3#2']);
  assert.deepEqual(skipStep2.sent, []);

  // Case 3: Legacy prior-booking key (sent before email-scoped keys existed) also blocks duplicate step 3 while allowing step 4 and reminder 5.
  sentKeys.add(idempotencyKeyFor('u2', 3));
  const skipLegacyStep3 = await runSequence(step3Tick, {
    live: true, since: null, fetchBookings: async () => [movedAgain], sentStore: store,
    sendEmail: async () => { throw new Error('must not resend legacy prior-booking email 3'); },
  });
  assert.deepEqual(skipLegacyStep3.alreadySent, ['u3#3']);

  const sendStep4 = await runSequence(step4Tick, {
    live: true, since: null, fetchBookings: async () => [movedAgain], sentStore: store,
    sendEmail: async () => true,
  });
  assert.deepEqual(sendStep4.sent, ['u3#4']);

  // Fixed reminders (5 & 6) are always per-booking so a moved call gets fresh reminders for the new time.
  sentKeys.add(idempotencyKeyFor('u2', 5));
  const sendFreshReminder5 = await runSequence(step5Tick, {
    live: true, since: null, fetchBookings: async () => [movedAgain], sentStore: store,
    sendEmail: async () => true,
  });
  assert.deepEqual(sendFreshReminder5.sent, ['u3#5']);
});

test('sequence defaults to live unless BOOKED_CALL_SEQUENCE is off/dry_run, fails loud without RESEND_API_KEY, and documents env vars', async () => {
  assert.equal(isSequenceLive(undefined), true);
  assert.equal(isSequenceLive(''), true);
  assert.equal(isSequenceLive('live'), true);
  assert.equal(isSequenceLive('true'), true);
  assert.equal(isSequenceLive('off'), false);
  assert.equal(isSequenceLive('OFF'), false);
  assert.equal(isSequenceLive('dry_run'), false);
  assert.equal(isSequenceLive('dry-run'), false);
  assert.throws(() => isSequenceLive('paused'), /Unrecognized BOOKED_CALL_SEQUENCE/);

  const prevSwitch = process.env.BOOKED_CALL_SEQUENCE;
  const prevCron = process.env.CRON_SECRET;
  const prevResend = process.env.RESEND_API_KEY;
  const prevErr = console.error;
  const errors: string[] = [];
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(' '));

  try {
    delete process.env.BOOKED_CALL_SEQUENCE;
    const plan = planFor(josh, new Date(josh.bookedAt));
    const tick = new Date(plan[0].sendAt.getTime() + 60_000);
    const emptyStore: SequenceSentStore = { has: async () => false, mark: async () => {} };

    const defaultLiveReport = await runSequence(tick, {
      since: null,
      fetchBookings: async () => [josh],
      sentStore: emptyStore,
      sendEmail: async () => true,
    });
    assert.equal(defaultLiveReport.live, true);
    assert.deepEqual(defaultLiveReport.sent, ['u1#2']);

    process.env.BOOKED_CALL_SEQUENCE = 'dry_run';
    let dryRunSent = false;
    const pausedReport = await runSequence(tick, {
      since: null,
      fetchBookings: async () => [josh],
      sentStore: emptyStore,
      sendEmail: async () => { dryRunSent = true; return true; },
    });
    assert.equal(pausedReport.live, false);
    assert.equal(dryRunSent, false);
    assert.deepEqual(pausedReport.due, ['u1#2']);

    // Cron endpoint returns HTTP 500 loudly when live and RESEND_API_KEY is missing.
    delete process.env.BOOKED_CALL_SEQUENCE;
    process.env.CRON_SECRET = 'test-cron-secret';
    delete process.env.RESEND_API_KEY;
    const res = await runSequenceCronGet(
      new Request('https://www.loudface.co/api/cron/booked-call-sequence', {
        headers: { authorization: 'Bearer test-cron-secret' },
      }),
    );
    assert.equal(res.status, 500);
    assert.ok(errors.some((line) => line.includes('RESEND_API_KEY')));

    // .env.example documents the required sequence & cron environment variables.
    const envExample = readFileSync(join(process.cwd(), '.env.example'), 'utf8');
    for (const key of ['BOOKED_CALL_SEQUENCE', 'CAL_API_KEY', 'RESEND_API_KEY', 'CRON_SECRET']) {
      assert.match(envExample, new RegExp(`\\b${key}\\b`), `.env.example must document ${key}`);
    }
  } finally {
    console.error = prevErr;
    if (prevSwitch === undefined) delete process.env.BOOKED_CALL_SEQUENCE; else process.env.BOOKED_CALL_SEQUENCE = prevSwitch;
    if (prevCron === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prevCron;
    if (prevResend === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = prevResend;
  }
});

test('every email window closes before the call starts', () => {
  for (const s of planFor(josh, new Date(josh.bookedAt))) assert.ok(s.until < new Date(josh.startTime));
});

test('the page decides the case study', () => {
  assert.equal(verticalOf('https://www.loudface.co/apply/legal?utm_source=facebook'), 'legal');
  assert.equal(verticalOf('https://www.loudface.co/apply/saas'), 'saas');
  assert.equal(verticalOf('https://www.loudface.co/apply'), 'info');
  assert.equal(verticalOf(undefined), 'site');
});

test('a typed website reads as its host, and every email renders with no placeholder or em dash', () => {
  const lead = leadFor(josh)!;
  assert.equal(lead.site, 'accidentaldefenders.com');
  assert.equal(lead.tzLabel, '(PST, your time)');
  for (const make of Object.values(SEQUENCE_EMAILS)) {
    const e = make(lead);
    assert.ok(!e.html.includes('{{') && !e.text.includes('{{'));
    assert.ok(!/[—–]/.test(e.html + e.text + e.subject), `dash in ${e.subject}`);
  }
});

test('no email in any vertical mentions the guarantee, and every image it uses is in public/email/precall', () => {
  const lead = leadFor(josh)!;
  for (const vertical of ['legal', 'saas', 'info', 'site'] as const) {
    for (const make of Object.values(SEQUENCE_EMAILS)) {
      const e = make({ ...lead, vertical });
      assert.ok(!/3&times;|3×|3x your|guarantee|for free/i.test(e.html + e.text + e.subject), `guarantee in ${vertical} ${e.subject}`);
      for (const [, file] of e.html.matchAll(/https:\/\/www\.loudface\.co\/email\/precall\/([\w.-]+)/g)) {
        assert.ok(existsSync(join(process.cwd(), 'public/email/precall', file)), `missing image ${file}`);
      }
    }
  }
});

test('email 4 never repeats the quote from email 3', () => {
  assert.ok(!quotesFor('saas').some((q) => q.id === 'kevin'));
  assert.ok(!quotesFor('site').some((q) => q.id === 'kenneth'));
  assert.equal(quotesFor('legal').length, 3);
});

test('only accepted intro calls from outside LoudFace come back from Cal.com as leads', () => {
  const cal = {
    uid: 'c1', status: 'accepted', start: josh.startTime, createdAt: josh.bookedAt, eventTypeId: 7718812,
    eventType: { slug: 'loudface-intro-call-apply' }, attendees: [{ name: 'Josh', email: 'Josh@Example.com', timeZone: 'America/Los_Angeles' }],
    bookingFieldsResponses: { website: 'https://accidentaldefenders.com' }, metadata: { src: 'https://www.loudface.co/apply/legal' },
    meetingUrl: 'https://meet.google.com/abc-defg-hij', rescheduledFromUid: null,
  };
  const b = toLeadBooking(cal)!;
  assert.equal(b.email, 'josh@example.com');
  assert.equal(b.company, 'https://accidentaldefenders.com');
  assert.equal(b.rescheduledFromUid, undefined);
  assert.equal(toLeadBooking({ ...cal, rescheduledFromUid: 'old' })!.rescheduledFromUid, 'old');
  assert.equal(toLeadBooking({ ...cal, fromReschedule: 'older' })!.rescheduledFromUid, 'older');
  assert.equal(toLeadBooking({ ...cal, eventTypeId: 1, eventType: { slug: 'quick-chat-with-arnel' } }), null);
  assert.equal(toLeadBooking({ ...cal, status: 'cancelled' }), null);
  assert.equal(toLeadBooking({ ...cal, attendees: [{ name: 'Arnel', email: 'arnel@loudface.co' }] }), null);
  assert.equal(toLeadBooking({ ...cal, attendees: [{ name: 'Test (ignore)', email: 'a@b.com' }] }), null);
});

test('no pre-call email or public ai-instructions page mentions Trustpilot or Sarig Reichert', () => {
  const lead = leadFor(josh)!;
  for (const vertical of ['legal', 'saas', 'info', 'site'] as const) {
    for (const make of Object.values(SEQUENCE_EMAILS)) {
      const e = make({ ...lead, vertical });
      const blob = `${e.subject}\n${e.preheader}\n${e.html}\n${e.text}`;
      assert.doesNotMatch(blob, /trustpilot/i, `Trustpilot found in ${vertical} ${e.subject}`);
      assert.doesNotMatch(blob, /sarig\s+reichert/i, `Sarig Reichert found in ${vertical} ${e.subject}`);
      assert.doesNotMatch(blob, /exceeded expectations/i, `Flagged Trustpilot review text in ${vertical} ${e.subject}`);
    }
  }
  for (const fromAd of [false, true]) {
    const html = emailTemplate(fromAd);
    assert.doesNotMatch(html, /trustpilot/i);
    assert.doesNotMatch(html, /sarig\s+reichert/i);
  }
  assert.equal(existsSync(join(process.cwd(), 'public/email/precall/icon-trustpilot.png')), false);
  const aiInstructions = readFileSync(join(process.cwd(), 'src/data/content/ai-instructions-v11.json'), 'utf8');
  assert.doesNotMatch(aiInstructions, /trustpilot/i);
});

test('email 1 uses the approved 106x Genie, 10.5x TradeMomentum, and 16x Delshad figures with no banned May 2026 baseline', () => {
  const full = emailTemplate(false);
  assert.equal(full.split(PAID_ADS_SENTENCES).length - 1, 1, 'the template must hold the sentence exactly once');
  const ad = emailTemplate(true);
  assert.ok(!ad.includes('paid ads'));
  assert.ok(ad.includes('the first lead from search closed inside a month: $6,000.'));
  assert.equal(full.length - ad.length, PAID_ADS_SENTENCES.length);

  assert.doesNotMatch(full, /May 2026 average/i);
  assert.doesNotMatch(full, /\b50x\b/);
  assert.doesNotMatch(full, /\b9\.1x\b/);
  assert.doesNotMatch(full, /\b14\.9x\b/);
  assert.match(full, /\b106x\b/);
  assert.match(full, /\b10\.5x\b/);
  assert.match(full, /\b16x\b/);
});
