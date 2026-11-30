/**
 * /ai-audit server-side lead delivery and Phase 1 multi-platform prompt formatting.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  deliverAuditLead,
  type ServerPostHogLike,
} from '../audit/lead-delivery';
import {
  countryRequiresConsent,
  resolvePostHogMode,
} from '../consent';
import { buildAuditLeadBlocks } from '../slack-notify';
import { formatPlatformResponses } from '../audit/extract-phase1';
import type { PlatformResult } from '../audit/types';

function makePlatformResults(charsPerResponse: number, perPlatform = 6): PlatformResult[] {
  const platforms = ['chatgpt', 'claude', 'gemini', 'perplexity'] as const;
  const out: PlatformResult[] = [];
  for (const platform of platforms) {
    for (let i = 1; i <= perPlatform; i++) {
      const marker = `[${platform}#${i}] `;
      const pad = 'x'.repeat(Math.max(0, charsPerResponse - marker.length));
      out.push({
        platform,
        mentioned: true,
        cited: false,
        sentiment: 'neutral',
        snippet: '',
        sources: [],
        rawResponse: marker + pad,
      });
    }
  }
  return out;
}

describe('AI Audit server-side lead delivery', () => {
  it('delivers EEA prospect leads to BOTH Slack and first-party server PostHog unconditionally', async () => {
    const slackPayloads: unknown[] = [];
    const events: Array<{ kind: string; args: unknown }> = [];
    const fakePostHog: ServerPostHogLike = {
      identify: (args) => events.push({ kind: 'identify', args }),
      capture: (args) => events.push({ kind: 'capture', args }),
      shutdown: async () => { events.push({ kind: 'shutdown', args: null }); },
    };

    const result = await deliverAuditLead(
      {
        auditId: 'aud_eea_1',
        email: 'Buyer@Acme.eu',
        contactName: 'Anna Schmidt',
        companyName: 'Acme EU',
        url: 'https://acme.eu',
        country: 'DE',
      },
      {
        notifySlack: async (lead) => {
          slackPayloads.push(lead);
          return true;
        },
        getPostHog: async () => fakePostHog,
      },
    );

    assert.equal(result.skippedInternal, false);
    if (!result.skippedInternal) {
      assert.equal(result.slackSent, true);
      assert.equal(result.posthogCaptured, true);
    }
    assert.deepEqual(events.map((e) => e.kind), ['identify', 'capture', 'shutdown']);
    const cap = events[1].args as { distinctId: string; event: string; properties: Record<string, unknown> };
    assert.equal(cap.distinctId, 'buyer@acme.eu');
    assert.equal(cap.event, 'audit_lead_captured');
    assert.equal(cap.properties.audit_id, 'aud_eea_1');
    assert.equal(cap.properties.country, 'DE');
    assert.equal(cap.properties.source, 'server');
    assert.equal(slackPayloads.length, 1);
    assert.deepEqual(slackPayloads[0], {
      auditId: 'aud_eea_1',
      email: 'buyer@acme.eu',
      contactName: 'Anna Schmidt',
      companyName: 'Acme EU',
      url: 'https://acme.eu',
      country: 'DE',
    });
  });

  it('fails open on missing/XX country headers, enables cookieless memory PostHog on /audit, and skips @loudface.co internal tests', async () => {
    // Missing/unknown geo headers (VPNs/proxies) do not misclassify non-EEA visitors as opt-in.
    assert.equal(countryRequiresConsent(undefined), false);
    assert.equal(countryRequiresConsent(null), false);
    assert.equal(countryRequiresConsent(''), false);
    assert.equal(countryRequiresConsent('XX'), false);
    assert.equal(countryRequiresConsent('T1'), false);
    assert.equal(countryRequiresConsent('US'), false);
    assert.equal(countryRequiresConsent('AE'), false);
    assert.equal(countryRequiresConsent('DE'), true);
    assert.equal(countryRequiresConsent('GB'), true);
    assert.equal(countryRequiresConsent('CH'), true);

    // Cookieless memory-only PostHog mode on /audit keeps EEA funnel measurable without device storage.
    assert.equal(
      resolvePostHogMode({ storedConsent: null, gpc: false, regionRequiresConsent: true, allowMemoryOnly: true }),
      'memory',
    );
    assert.equal(
      resolvePostHogMode({ storedConsent: null, gpc: false, regionRequiresConsent: true, allowMemoryOnly: false }),
      'disabled',
    );
    assert.equal(
      resolvePostHogMode({ storedConsent: 'denied', gpc: false, regionRequiresConsent: true, allowMemoryOnly: true }),
      'disabled',
    );
    assert.equal(
      resolvePostHogMode({ storedConsent: null, gpc: true, regionRequiresConsent: false, allowMemoryOnly: true }),
      'disabled',
    );
    assert.equal(
      resolvePostHogMode({ storedConsent: null, gpc: false, regionRequiresConsent: false, allowMemoryOnly: true }),
      'default',
    );
    assert.equal(
      resolvePostHogMode({ storedConsent: 'granted', gpc: true, regionRequiresConsent: true, allowMemoryOnly: false }),
      'default',
    );

    const auditLayoutSrc = readFileSync(new URL('../../app/(audit)/layout.tsx', import.meta.url), 'utf8');
    assert.match(auditLayoutSrc, /data-lf-ph-mode=\{POSTHOG_MEMORY_MODE\}/);

    let slackCalled = false;
    const internal = await deliverAuditLead(
      {
        auditId: 'aud_test',
        email: 'arnel@loudface.co',
        companyName: 'LoudFace',
        url: 'https://www.loudface.co',
        country: 'AE',
      },
      {
        notifySlack: async () => {
          slackCalled = true;
          return true;
        },
      },
    );
    assert.equal(internal.skippedInternal, true);
    assert.equal(slackCalled, false);
  });

  it('builds a Slack lead card with contact details and audit report URL, wired into POST /api/audit', () => {
    const blocks = buildAuditLeadBlocks({
      auditId: 'abc123def456',
      email: 'jane@acme.com',
      contactName: 'Jane Smith',
      companyName: 'Acme',
      url: 'https://acme.com',
      country: 'US',
    });
    const raw = JSON.stringify(blocks);
    assert.match(raw, /Jane Smith/);
    assert.match(raw, /jane@acme\.com/);
    assert.match(raw, /https:\/\/www\.loudface\.co\/audit\/abc123def456/);

    const routeSrc = readFileSync(new URL('../../app/api/audit/route.ts', import.meta.url), 'utf8');
    assert.match(routeSrc, /deliverAuditLead\(/);
  });
});

describe('AI Audit Phase 1 formatPlatformResponses balanced budgeting', () => {
  it('includes all 24 responses across all 4 platforms under the default budget', () => {
    const results = makePlatformResults(700, 6);
    const formatted = formatPlatformResponses(results);

    for (const platform of ['chatgpt', 'claude', 'gemini', 'perplexity']) {
      assert.ok(formatted.includes(`─── ${platform} ───`), `missing section for ${platform}`);
      for (let i = 1; i <= 6; i++) {
        assert.ok(formatted.includes(`[${platform}#${i}]`), `missing ${platform}#${i}`);
      }
    }
    assert.ok(!formatted.includes('truncated'), '24 x 700-char responses should fit without truncation');
  });

  it('guarantees balanced representation for every platform even under a tight 4,500-char cap', () => {
    const results = makePlatformResults(1200, 6);
    const formatted = formatPlatformResponses(results, 4500);

    for (const platform of ['chatgpt', 'claude', 'gemini', 'perplexity']) {
      assert.ok(formatted.includes(`─── ${platform} ───`), `platform ${platform} starved under 4500 cap`);
      assert.ok(formatted.includes(`[${platform}#1]`), `first response of ${platform} missing under 4500 cap`);
    }
    assert.ok(formatted.length <= 4500, `formatted length ${formatted.length} exceeded 4500 cap`);
  });

  it('redistributes surplus budget from short platforms to longer platforms', () => {
    const shortGemini: PlatformResult = {
      platform: 'gemini',
      mentioned: true,
      cited: false,
      sentiment: 'neutral',
      snippet: '',
      sources: [],
      rawResponse: '[gemini#1] Short answer.',
    };
    const longChatGpt = Array.from({ length: 4 }, (_, i): PlatformResult => ({
      platform: 'chatgpt',
      mentioned: true,
      cited: false,
      sentiment: 'neutral',
      snippet: '',
      sources: [],
      rawResponse: `[chatgpt#${i + 1}] ` + 'y'.repeat(500),
    }));
    const formatted = formatPlatformResponses([...longChatGpt, shortGemini], 2400);
    assert.ok(formatted.includes('[gemini#1] Short answer.'));
    assert.ok(formatted.includes('[chatgpt#4]'), 'unused gemini budget should let chatgpt include all 4 responses');
  });
});
