/**
 * Private /p/<token> and /a/<token> unlock telemetry, non-spoofable IP rate limiting,
 * live consent reactivation, and unified pre-push/CI test execution.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerPostHogLike } from '../audit/lead-delivery';
import { processPrivateDocUnlock } from '../private-doc-unlock';
import { parseProposalTelemetryBody, processProposalTelemetry } from '../proposal-telemetry';
import {
  buildDocumentUnlockBlocks,
  notifySlackOfDocumentUnlock,
  type DocumentUnlockNotification,
} from '../slack-notify';
import { auditCookieName, proposalCookieName } from '../proposal-token';

const ROOT = process.cwd();
const VALID_TOKEN = 'abc234def567ghi892jkl345mn';

describe('Private proposal & audit unlock telemetry and IP rate-limit key', () => {
  it('builds Slack unlock cards with client/reader info and document link, never pricing or access codes', () => {
    const proposalBlocks = buildDocumentUnlockBlocks({
      surface: 'proposal',
      token: VALID_TOKEN,
      clientName: 'Acme Corp',
      readerName: 'Jane Doe',
      readerEmail: 'jane@acme.com',
      country: 'gb',
    });
    const rawProposal = JSON.stringify(proposalBlocks);
    assert.match(rawProposal, /Acme Corp opened their proposal/);
    assert.match(rawProposal, /Acme Corp/);
    assert.match(rawProposal, /Jane Doe/);
    assert.match(rawProposal, /jane@acme\.com/);
    assert.match(rawProposal, /United Kingdom/);
    assert.match(rawProposal, new RegExp(`https://www\\.loudface\\.co/p/${VALID_TOKEN}`));

    const auditBlocks = buildDocumentUnlockBlocks({
      surface: 'audit',
      token: VALID_TOKEN,
      clientName: 'Beta Inc',
      country: 'de',
    });
    const rawAudit = JSON.stringify(auditBlocks);
    assert.match(rawAudit, /Beta Inc opened their audit/);
    assert.match(rawAudit, new RegExp(`https://www\\.loudface\\.co/a/${VALID_TOKEN}`));
  });

  it('uses non-spoofable IP extraction, notifies Slack on external unlock, and suppresses lf_internal=1', async () => {
    const seenRateKeys: string[] = [];
    const notifications: DocumentUnlockNotification[] = [];

    const makeConfig = (overrides: Partial<Parameters<typeof processPrivateDocUnlock>[0]> = {}) => ({
      surface: 'proposal' as const,
      token: VALID_TOKEN,
      submittedCode: 'ABCD-2345',
      headers: new Headers({
        // Attacker spoofs front of x-forwarded-for; real client IP is last entry.
        'x-forwarded-for': '1.2.3.4, 203.0.113.88',
        'cf-ipcountry': 'DE',
      }),
      internalCookieValue: undefined,
      cookieName: proposalCookieName,
      cookiePath: (t: string) => `/p/${t}`,
      redirectPath: (t: string) => `/p/${t}?unlocked=1`,
      checkRateLimit: (key: string) => {
        seenRateKeys.push(key);
        return { allowed: true };
      },
      recordFailedAttempt: () => {},
      clearAttempts: () => {},
      isLive: () => true,
      codeMatches: (a: string, b: string) => a === b,
      signCookie: (t: string) => `v1.sig.${t}`,
      fetchGate: async () => ({ accessCode: 'ABCD-2345', validUntil: '2027-06-01', status: 'sent' as const }),
      fetchMetadata: async () => ({ clientName: 'Acme EU', preparedFor: ['Anna'], readerEmail: 'anna@acme.eu' }),
      notifyUnlock: async (doc: DocumentUnlockNotification) => {
        notifications.push(doc);
        return true;
      },
      ...overrides,
    });

    // External EEA prospect unlock -> notifies Slack with DE country and uses last XFF IP.
    const external = await processPrivateDocUnlock(makeConfig());
    assert.equal(external.ok, true);
    if (external.ok) {
      assert.equal(external.notified, true);
      assert.equal(external.cookiePath, `/p/${VALID_TOKEN}`);
    }
    assert.equal(seenRateKeys[0], `${VALID_TOKEN}:203.0.113.88`, 'must ignore spoofed first x-forwarded-for IP');
    assert.equal(notifications.length, 1);
    assert.deepEqual(notifications[0], {
      surface: 'proposal',
      token: VALID_TOKEN,
      clientName: 'Acme EU',
      readerName: 'Anna',
      readerEmail: 'anna@acme.eu',
      country: 'DE',
    });

    // Internal team open (lf_internal=1) -> unlocks silently without Slack alert.
    let fetchedMetaForInternal = false;
    const internal = await processPrivateDocUnlock(
      makeConfig({
        surface: 'audit',
        rateKeyPrefix: 'audit',
        cookieName: auditCookieName,
        cookiePath: (t) => `/a/${t}`,
        redirectPath: (t) => `/a/${t}?unlocked=1`,
        internalCookieValue: '1',
        fetchMetadata: async () => {
          fetchedMetaForInternal = true;
          return { clientName: 'Acme EU' };
        },
      }),
    );
    assert.equal(internal.ok, true);
    if (internal.ok) assert.equal(internal.notified, false);
    assert.equal(fetchedMetaForInternal, false);
    assert.equal(notifications.length, 1, 'internal open must not trigger Slack alert');
    assert.equal(seenRateKeys[1], `audit:${VALID_TOKEN}:203.0.113.88`);
  });

  it('routes unlock alerts to SLACK_PROPOSAL_ALERT_CHANNEL, refuses silent misroute when bot token is missing, and falls back to webhook otherwise', async () => {
    const prevBot = process.env.SLACK_BOT_TOKEN;
    const prevChannel = process.env.SLACK_PROPOSAL_ALERT_CHANNEL;
    const prevWebhook = process.env.SLACK_LEADS_WEBHOOK_URL;
    const prevFetch = globalThis.fetch;
    const prevError = console.error;

    const calls: Array<{ url: string; init: RequestInit }> = [];
    const errors: string[] = [];
    console.error = (...args: unknown[]) => errors.push(args.map(String).join(' '));
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof globalThis.fetch;

    try {
      // 1. Dedicated bot channel path
      process.env.SLACK_BOT_TOKEN = 'test-slack-bot-credential';
      process.env.SLACK_PROPOSAL_ALERT_CHANNEL = 'C01234567';
      process.env.SLACK_LEADS_WEBHOOK_URL = 'https://hooks.slack.com/services/T/B/X';
      const okBot = await notifySlackOfDocumentUnlock({
        surface: 'proposal',
        token: VALID_TOKEN,
        clientName: 'Acme',
      });
      assert.equal(okBot, true);
      assert.equal(calls[0].url, 'https://slack.com/api/chat.postMessage');
      assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer test-slack-bot-credential');

      // 2. Configured alert channel without bot token fails loud instead of misrouting to leads webhook
      delete process.env.SLACK_BOT_TOKEN;
      const missingBot = await notifySlackOfDocumentUnlock({
        surface: 'proposal',
        token: VALID_TOKEN,
        clientName: 'Acme',
      });
      assert.equal(missingBot, false);
      assert.equal(calls.length, 1, 'must not silently fall back to leads webhook when dedicated channel is set');
      assert.ok(errors.some((e) => e.includes('SLACK_BOT_TOKEN')));

      // 3. No dedicated alert channel -> falls back to SLACK_LEADS_WEBHOOK_URL
      delete process.env.SLACK_PROPOSAL_ALERT_CHANNEL;
      const okWebhook = await notifySlackOfDocumentUnlock({
        surface: 'audit',
        token: VALID_TOKEN,
        clientName: 'Beta',
      });
      assert.equal(okWebhook, true);
      assert.equal(calls[1].url, 'https://hooks.slack.com/services/T/B/X');
    } finally {
      globalThis.fetch = prevFetch;
      console.error = prevError;
      if (prevBot === undefined) delete process.env.SLACK_BOT_TOKEN; else process.env.SLACK_BOT_TOKEN = prevBot;
      if (prevChannel === undefined) delete process.env.SLACK_PROPOSAL_ALERT_CHANNEL; else process.env.SLACK_PROPOSAL_ALERT_CHANNEL = prevChannel;
      if (prevWebhook === undefined) delete process.env.SLACK_LEADS_WEBHOOK_URL; else process.env.SLACK_LEADS_WEBHOOK_URL = prevWebhook;
    }
  });

  it('removes ProposalConsentPrompt from private layouts and uses cookieless server telemetry instead', () => {
    assert.equal(existsSync(join(ROOT, 'src/components/proposal/ProposalConsentPrompt.tsx')), false);
    for (const rel of ['src/app/(proposal)/layout.tsx', 'src/app/(audit-report)/layout.tsx']) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      assert.doesNotMatch(src, /ProposalConsentPrompt/, `${rel} must not mount ProposalConsentPrompt`);
    }

    const analyticsSrc = readFileSync(join(ROOT, 'src/components/proposal/ProposalAnalytics.tsx'), 'utf8');
    assert.doesNotMatch(analyticsSrc, /posthog-client|from ['"]@\/lib\/consent['"]/);
    assert.match(analyticsSrc, /\/telemetry/);
  });

  it('authorizes cookieless proposal/audit server telemetry by access cookie, honors lf_internal=1, and forwards events to server PostHog', async () => {
    assert.equal(parseProposalTelemetryBody(null), null);
    assert.equal(parseProposalTelemetryBody({ state: 'unlocked', events: [] }), null);
    assert.equal(parseProposalTelemetryBody({ state: 'unlocked', events: [{ kind: 'section_viewed', section: '   ' }] }), null);

    const identified: Array<{ distinctId: string; properties?: Record<string, unknown> }> = [];
    const captured: Array<{ distinctId: string; event: string; properties?: Record<string, unknown> }> = [];
    let shutdownCalls = 0;
    const fakePostHog: ServerPostHogLike = {
      identify: (args) => identified.push(args),
      capture: (args) => captured.push(args),
      shutdown: async () => { shutdownCalls += 1; },
    };

    let metaReads = 0;
    const baseConfig = (overrides: Partial<Parameters<typeof processProposalTelemetry>[0]> = {}) => ({
      surface: 'proposal' as const,
      token: VALID_TOKEN,
      body: {
        state: 'unlocked',
        events: [
          { kind: 'opened' },
          { kind: 'unlocked' },
          { kind: 'section_viewed', section: 'pricing', sectionType: 'pricingTiersSection' },
          { kind: 'pricing_viewed', section: 'pricing' },
        ],
      },
      accessCookieValue: 'v1.valid',
      internalCookieValue: undefined,
      isLive: () => true,
      verifyCookie: (val: string | undefined) => val === 'v1.valid',
      fetchGate: async () => ({ accessCode: 'ABCD-2345', validUntil: '2027-06-01', status: 'sent' as const }),
      fetchMetadata: async () => {
        metaReads += 1;
        return { clientName: 'Acme EU', preparedFor: ['Anna'], readerEmail: 'Anna@Acme.eu' };
      },
      getPostHog: () => fakePostHog,
      ...overrides,
    });

    // 1. Unlocked proposal with valid access cookie -> identifies reader and captures all 4 events.
    const ok = await processProposalTelemetry(baseConfig());
    assert.deepEqual(ok, { ok: true, status: 204, skippedInternal: false, captured: 4 });
    assert.equal(metaReads, 1);
    assert.equal(shutdownCalls, 1);
    assert.deepEqual(identified, [
      { distinctId: 'anna@acme.eu', properties: { email: 'anna@acme.eu', name: 'Anna', company: 'Acme EU' } },
    ]);
    assert.deepEqual(captured.map((e) => e.event), [
      'proposal_opened',
      'proposal_unlocked',
      'proposal_section_viewed',
      'proposal_pricing_viewed',
    ]);

    // 2. Missing/invalid access cookie attempting unlocked telemetry -> 403, zero metadata reads.
    identified.length = 0;
    captured.length = 0;
    const unauth = await processProposalTelemetry(baseConfig({ accessCookieValue: undefined }));
    assert.equal(unauth.ok, false);
    if (!unauth.ok) assert.equal(unauth.status, 403);
    assert.equal(metaReads, 1, 'unauthenticated beacon must never read private metadata');
    assert.equal(captured.length, 0);

    // 3. Locked page open without access cookie -> succeeds without reading private metadata.
    const lockedOpen = await processProposalTelemetry(
      baseConfig({
        surface: 'audit',
        accessCookieValue: undefined,
        body: { state: 'locked', events: [{ kind: 'opened' }] },
      }),
    );
    assert.deepEqual(lockedOpen, { ok: true, status: 204, skippedInternal: false, captured: 1 });
    assert.equal(metaReads, 1, 'locked open must never fetch private metadata');
    assert.equal(identified.length, 0);
    assert.equal(captured[0]?.event, 'audit_opened');
    assert.equal('client_name' in (captured[0]?.properties ?? {}), false);

    // 4. Internal LoudFace browser (lf_internal=1) -> suppressed before Sanity or PostHog.
    captured.length = 0;
    let gateCalledForInternal = false;
    const internal = await processProposalTelemetry(
      baseConfig({
        internalCookieValue: '1',
        fetchGate: async () => {
          gateCalledForInternal = true;
          return null;
        },
      }),
    );
    assert.deepEqual(internal, { ok: true, status: 204, skippedInternal: true, captured: 0 });
    assert.equal(gateCalledForInternal, false);
    assert.equal(captured.length, 0);

    // 5. Invalid token or non-live document -> 404.
    const badToken = await processProposalTelemetry(baseConfig({ token: 'short' }));
    assert.equal(badToken.ok, false);
    if (!badToken.ok) assert.equal(badToken.status, 404);

    // 6. Server PostHog failure fails loud with 502 instead of hiding behind 204.
    const prevErr = console.error;
    console.error = () => {};
    try {
      const brokenPh = await processProposalTelemetry(
        baseConfig({
          getPostHog: () => ({
            identify: () => {},
            capture: () => {},
            shutdown: async () => { throw new Error('posthog down'); },
          }),
        }),
      );
      assert.equal(brokenPh.ok, false);
      if (!brokenPh.ok) assert.equal(brokenPh.status, 502);
    } finally {
      console.error = prevErr;
    }
  });
});

describe('Unified test wiring in pre-push and CI', () => {
  it('runs test:unit and check:editor in both .githooks/pre-push and .github/workflows/typecheck.yml', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    assert.ok(pkg.scripts?.['test:unit'], 'package.json must define test:unit');

    const prePush = readFileSync(join(ROOT, '.githooks/pre-push'), 'utf8');
    assert.match(prePush, /\btest:unit\b/, '.githooks/pre-push must run test:unit');
    assert.match(prePush, /\bcheck:editor\b/, '.githooks/pre-push must run check:editor');

    const ci = readFileSync(join(ROOT, '.github/workflows/typecheck.yml'), 'utf8');
    assert.match(ci, /npm run test:unit/, 'CI workflow must run npm run test:unit');
    assert.match(ci, /npm run check:editor/, 'CI workflow must run npm run check:editor');
  });
});
