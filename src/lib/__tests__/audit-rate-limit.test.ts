import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkAuditRateLimit,
  createMemoryRateLimiter,
  FALLBACK_GLOBAL_LIMIT,
  PER_IP_LIMIT,
  PER_IP_WINDOW,
} from '../audit/rate-limit';
import { cleanDomain, normalizeAuditUrl } from '../audit/extract-brand';
import { getAuditRecord, setAuditRecord } from '../audit/pipeline';
import type { AuditRecord } from '../audit/types';
import { maxDuration } from '../../app/api/audit/route';

describe('audit rate-limit fallback', () => {
  it('enforces per-IP limits and resets after the window elapses', () => {
    const limiter = createMemoryRateLimiter({
      perIpLimit: 3,
      perIpWindowSec: 60,
      globalLimit: 20,
      globalWindowSec: 60,
    });

    const t0 = 1_700_000_000_000;
    assert.equal(limiter.check('1.2.3.4', t0), null);
    assert.equal(limiter.check('1.2.3.4', t0 + 1000), null);
    assert.equal(limiter.check('1.2.3.4', t0 + 2000), null);
    assert.match(limiter.check('1.2.3.4', t0 + 3000) ?? '', /Maximum 3 audits/);

    // Different IP is still allowed in the same window.
    assert.equal(limiter.check('5.6.7.8', t0 + 3000), null);

    // After the 60s window expires, the first IP is allowed again.
    assert.equal(limiter.check('1.2.3.4', t0 + 61_000), null);
  });

  it('caps global fallback spend per instance and bounds stored IP map size', () => {
    const limiter = createMemoryRateLimiter({
      perIpLimit: 3,
      perIpWindowSec: 3600,
      globalLimit: 4,
      globalWindowSec: 3600,
      maxIpEntries: 3,
    });

    const t0 = 1_700_000_000_000;
    assert.equal(limiter.check('10.0.0.1', t0), null);
    assert.equal(limiter.check('10.0.0.2', t0 + 1), null);
    assert.equal(limiter.check('10.0.0.3', t0 + 2), null);
    assert.equal(limiter.check('10.0.0.4', t0 + 3), null);
    assert.ok(limiter.size() <= 3, `expected bounded IP table <= 3, got ${limiter.size()}`);
    assert.match(limiter.check('10.0.0.5', t0 + 4) ?? '', /temporarily busy/i);
  });

  it('unblocks /api/audit with bounded fallback when Redis is suspended/unreachable', async () => {
    const memory = createMemoryRateLimiter();
    const brokenRedis = async () => {
      throw new Error('ERR max requests limit exceeded (Redis suspended)');
    };
    const origError = console.error;
    let errorLogs = 0;
    console.error = () => {
      errorLogs += 1;
    };

    try {
      for (let i = 0; i < PER_IP_LIMIT; i++) {
        assert.equal(await checkAuditRateLimit('203.0.113.10', brokenRedis, memory), null);
      }
      const blocked = await checkAuditRateLimit('203.0.113.10', brokenRedis, memory);
      assert.match(blocked ?? '', /Rate limit exceeded/);

      // Different IPs remain allowed up to FALLBACK_GLOBAL_LIMIT total.
      let allowedOthers = 0;
      for (let i = 0; i < FALLBACK_GLOBAL_LIMIT; i++) {
        const res = await checkAuditRateLimit(`203.0.113.${20 + i}`, brokenRedis, memory);
        if (res === null) allowedOthers += 1;
      }
      assert.equal(allowedOthers, FALLBACK_GLOBAL_LIMIT - PER_IP_LIMIT);
      assert.ok(errorLogs > 0, 'Redis failure must be logged loudly before falling back');
    } finally {
      console.error = origError;
    }
  });

  it('uses Redis counters when Redis is healthy', async () => {
    const counts = new Map<string, number>();
    const expiries = new Map<string, number>();
    const healthyRedis = async () => ({
      async incr(key: string) {
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return next;
      },
      async expire(key: string, seconds: number) {
        expiries.set(key, seconds);
        return 1;
      },
    });
    const memory = createMemoryRateLimiter();

    assert.equal(await checkAuditRateLimit('198.51.100.1', healthyRedis, memory), null);
    assert.equal(memory.size(), 0, 'healthy Redis should not touch memory fallback');
    assert.equal(counts.get('ratelimit:audit:ip:198.51.100.1'), 1);
    assert.equal(expiries.get('ratelimit:audit:ip:198.51.100.1'), PER_IP_WINDOW);
  });

  it('persists contactName through the bounded in-memory audit fallback when Redis is unavailable', async () => {
    const prevUrl = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    const origWarn = console.warn;
    console.warn = () => {};

    const sample: AuditRecord = {
      id: 'fallback-test-1',
      input: {
        url: 'https://acme.com',
        email: 'jane@acme.com',
        companyName: 'Acme',
        contactName: 'Jane Smith',
        brandSource: 'title',
      },
      status: 'processing',
      progress: 0,
      currentPhase: 'Starting audit...',
      createdAt: '2026-11-28T12:00:00.000Z',
    };

    try {
      await setAuditRecord(sample);
      const loaded = await getAuditRecord('fallback-test-1');
      assert.equal(loaded?.input.contactName, 'Jane Smith');
      assert.equal(loaded?.input.companyName, 'Acme');
      // Unknown records still fail loudly when Redis is down instead of pretending 404.
      await assert.rejects(() => getAuditRecord('never-stored-id'), /REDIS_URL/);
    } finally {
      console.warn = origWarn;
      if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
    }
  });

  it('exports maxDuration = 300 on POST /api/audit', () => {
    assert.equal(maxDuration, 300);
  });

  it('raises PER_IP_LIMIT to 10 and skips per-IP bucketing when client IP is null', async () => {
    assert.equal(PER_IP_LIMIT, 10);

    // Redis path: null IP increments only global key, never ratelimit:audit:ip:unknown.
    const counts = new Map<string, number>();
    const healthyRedis = async () => ({
      async incr(key: string) {
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return next;
      },
      async expire() {
        return 1;
      },
    });
    const memory = createMemoryRateLimiter();
    for (let i = 0; i < PER_IP_LIMIT + 2; i++) {
      assert.equal(await checkAuditRateLimit(null, healthyRedis, memory), null);
    }
    assert.equal(counts.has('ratelimit:audit:ip:unknown'), false);
    assert.equal(counts.get('ratelimit:audit:global'), PER_IP_LIMIT + 2);

    // Memory fallback path: null IP bypasses per-IP cap but still respects global cap.
    const fallback = createMemoryRateLimiter({ perIpLimit: 2, globalLimit: 5 });
    for (let i = 0; i < 5; i++) {
      assert.equal(fallback.check(null), null);
    }
    assert.equal(fallback.size(), 0);
    assert.match(fallback.check(null) ?? '', /temporarily busy/i);
  });

  it('normalizes URLs with whitespace, query params without slash, punycode TLDs, and IDNs while rejecting invalid links', () => {
    assert.equal(normalizeAuditUrl('  https://acme.com?utm_source=meta  '), 'https://acme.com');
    assert.equal(normalizeAuditUrl('acme.com?ref=linkedin'), 'https://acme.com');
    assert.equal(normalizeAuditUrl('https://www.Acme.com/pricing/'), 'https://www.acme.com/pricing');
    assert.equal(normalizeAuditUrl('https://example.xn--p1ai/about'), 'https://example.xn--p1ai/about');
    assert.equal(normalizeAuditUrl('bücher.de?ref=1'), 'https://xn--bcher-kva.de');
    assert.equal(normalizeAuditUrl('пример.рф'), 'https://xn--e1afmkfd.xn--p1ai');

    assert.equal(cleanDomain('https://acme.com?utm_source=meta'), 'acme.com');
    assert.equal(cleanDomain('https://www.acme.com#top'), 'acme.com');

    for (const bad of ['', 'not a url', 'localhost', '127.0.0.1', 'ftp://acme.com', 'custom.scheme://acme.com', 'https://user:pass@acme.com', 'https://acme.com:80', 'https://acme.com:6379']) {
      assert.equal(normalizeAuditUrl(bad), null, `expected null for ${bad}`);
    }
  });

  it('checks idempotency and brand resolution before incrementing rate-limit quota in POST /api/audit', () => {
    const routeSrc = readFileSync(new URL('../../app/api/audit/route.ts', import.meta.url), 'utf8');
    const idempotencyIdx = routeSrc.indexOf('redis.get(idempotencyKey)');
    const brandIdx = routeSrc.indexOf('extractBrandFromUrl(');
    const rateLimitIdx = routeSrc.indexOf('checkAuditRateLimit(');

    assert.ok(idempotencyIdx > 0 && brandIdx > 0 && rateLimitIdx > 0);
    assert.ok(idempotencyIdx < rateLimitIdx, 'idempotency pre-check must run before checkAuditRateLimit');
    assert.ok(brandIdx < rateLimitIdx, 'extractBrandFromUrl must run before checkAuditRateLimit');
    assert.doesNotMatch(routeSrc, /extractClientIp\([^)]+\)\s*\?\?\s*['"]unknown['"]/);
  });
});
