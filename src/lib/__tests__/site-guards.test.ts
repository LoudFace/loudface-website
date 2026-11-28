import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import nextConfig from '../../../next.config';
import { CODE_OWNED_SEO_PAGES, mergeSeoPagesForLlms } from '../code-owned-seo-pages';
import { createMetaPageViewTracker } from '../meta-pageview';

async function withSanityProjectId<T>(fn: () => Promise<T>): Promise<T> {
  const prevProjectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
  process.env.NEXT_PUBLIC_SANITY_PROJECT_ID ??= 'test-project';
  try {
    return await fn();
  } finally {
    if (prevProjectId === undefined) delete process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
    else process.env.NEXT_PUBLIC_SANITY_PROJECT_ID = prevProjectId;
  }
}

describe('gated prospect audits (/a/<token>) mirror /p/<token> protections', () => {
  it('blocks /a and /a/<token> in agent-surface sitePath()', async () => {
    await withSanityProjectId(async () => {
      const { sitePath } = await import('../agent-surface');
      assert.equal(sitePath('/a'), null);
      assert.equal(sitePath('/a/secret-token'), null);
      assert.equal(sitePath('https://www.loudface.co/a/secret-token.md'), null);
      assert.equal(sitePath('/p/secret-token'), null);
      assert.equal(sitePath('/pricing'), '/pricing');
    });
  });

  it('sets X-Robots-Tag: noindex, nofollow, noarchive on /a/:path* and omits /a/ from the Link header', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const auditRobots = rules.find((r) => r.source === '/a/:path*');
    assert.ok(auditRobots, 'expected /a/:path* header rule in next.config.ts');
    assert.deepEqual(auditRobots.headers, [
      { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
    ]);

    const linkRule = rules.find((r) => r.headers.some((h) => h.key === 'Link') && r.source !== '/');
    assert.ok(linkRule, 'expected catch-all Link header rule in next.config.ts');
    assert.match(linkRule.source, /\bp\|a\b/, 'Link header exclusion lookahead must include a alongside p');
  });

  it('refuses .md and Accept: text/markdown proxy rewrites for /a/<token> while keeping public pages negotiable', async () => {
    await withSanityProjectId(async () => {
      const { default: proxy } = await import('../../proxy');
      const auditMd = proxy(new NextRequest('https://www.loudface.co/a/secret-token.md'));
      assert.equal(auditMd.headers.get('x-middleware-rewrite'), null);

      const auditAccept = proxy(
        new NextRequest('https://www.loudface.co/a/secret-token', {
          headers: { accept: 'text/markdown' },
        }),
      );
      assert.equal(auditAccept.headers.get('x-middleware-rewrite'), null);

      // Sanity check: public pages still rewrite as expected.
      const publicMd = proxy(new NextRequest('https://www.loudface.co/pricing.md'));
      assert.match(publicMd.headers.get('x-middleware-rewrite') ?? '', /\/api\/llms-md\/pricing$/);

      const publicAccept = proxy(
        new NextRequest('https://www.loudface.co/pricing', {
          headers: { accept: 'text/markdown' },
        }),
      );
      assert.match(publicAccept.headers.get('x-middleware-rewrite') ?? '', /\/api\/llms-md\/pricing$/);
    });
  });
});

describe('code-owned /seo-for industry pages in llms discovery', () => {
  it('merges /seo-for/hr-tech, /seo-for/edtech, and /seo-for/ai-startups without duplicates and renders them in llms.txt and llms-full.txt', async () => {
    const merged = mergeSeoPagesForLlms([
      { slug: 'fintech', name: 'FinTech', heroDescription: 'SEO for fintech.' },
      { slug: 'hr-tech', name: 'Stale CMS HR Tech', heroDescription: 'Should be overridden by code.' },
    ]);

    const urls = merged.map((entry) => entry.url);
    assert.ok(urls.includes('https://www.loudface.co/seo-for/fintech'));
    for (const page of CODE_OWNED_SEO_PAGES) {
      const target = `https://www.loudface.co/seo-for/${page.slug}`;
      assert.equal(urls.filter((u) => u === target).length, 1, `expected ${target} exactly once`);
    }
    const hrTech = merged.find((e) => e.url.endsWith('/seo-for/hr-tech'));
    assert.equal(hrTech?.title, 'SEO, AEO and GEO for HR Tech SaaS');

    await withSanityProjectId(async () => {
      const { renderLlmsTxt, renderLlmsFullTxt } = await import('../llms-utils');
      const fixture = { services: [], caseStudies: [], blogPosts: [], research: [], seoPages: merged };
      for (const rendered of [renderLlmsTxt(fixture), renderLlmsFullTxt(fixture)]) {
        assert.match(rendered, /## Industry Pages/);
        assert.match(rendered, /https:\/\/www\.loudface\.co\/seo-for\/hr-tech/);
        assert.match(rendered, /https:\/\/www\.loudface\.co\/seo-for\/edtech/);
        assert.match(rendered, /https:\/\/www\.loudface\.co\/seo-for\/ai-startups/);
      }
    });
  });
});

describe('Meta Pixel SPA PageView tracking', () => {
  it('fires PageView once per client-side route transition without double-firing initial load and honors consent', () => {
    const calls: unknown[][] = [];
    const fbq = (...args: unknown[]) => {
      calls.push(args);
    };
    const tracker = createMetaPageViewTracker();

    // Before trackers load, route changes fire nothing.
    assert.equal(tracker.trackNavigation('/', { loaded: false, allowed: true, fbq }), false);
    assert.equal(calls.length, 0);

    // loadTrackers() sends initial PageView and marks the landing path.
    tracker.markInitial('/');
    assert.equal(tracker.trackNavigation('/', { loaded: true, allowed: true, fbq }), false);
    assert.equal(calls.length, 0);

    // Navigating to /pricing fires PageView once; repeating /pricing does not double-fire.
    assert.equal(tracker.trackNavigation('/pricing', { loaded: true, allowed: true, fbq }), true);
    assert.equal(tracker.trackNavigation('/pricing', { loaded: true, allowed: true, fbq }), false);
    assert.deepEqual(calls, [['track', 'PageView']]);

    // Withdrawing consent suppresses subsequent PageViews.
    assert.equal(tracker.trackNavigation('/contact', { loaded: true, allowed: false, fbq }), false);
    assert.equal(calls.length, 1);

    // Re-granting consent tracks the next navigation.
    assert.equal(tracker.trackNavigation('/contact', { loaded: true, allowed: true, fbq }), true);
    assert.equal(calls.length, 2);
  });
});
