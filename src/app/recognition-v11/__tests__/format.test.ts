import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanVerdict, honourOf, mapEngines, resolveMark } from '../format';

describe('honourOf', () => {
  it('lifts out the year (including leading years) and strips dangling trailing separators', () => {
    assert.deepEqual(honourOf('Top 14 Generative Engine Optimization (GEO) Agencies - 2026'), {
      honour: 'Top Generative Engine Optimization (GEO) Agencies',
      year: '2026',
    });
    assert.deepEqual(honourOf("2026's Best AEO Agencies for B2B SaaS"), {
      honour: 'Best AEO Agencies for B2B SaaS',
      year: '2026',
    });
    assert.deepEqual(honourOf('The 18 Best SaaS SEO Agencies for 2026 (Reviewed)'), {
      honour: 'The Best SaaS SEO Agencies (Reviewed)',
      year: '2026',
    });
  });
});

describe('cleanVerdict', () => {
  it('adds a colon after Best for labels and keeps clean verdicts', () => {
    assert.equal(
      cleanVerdict('Best for Fintech companies with published proof', 'label'),
      'Best for: Fintech companies with published proof',
    );
  });

  it('rejects question headings, metadata leaks, and mid-word clipped verdicts', () => {
    assert.equal(cleanVerdict('Who should consider its published GEO program?', 'heading'), null);
    assert.equal(cleanVerdict('Best for Crypto Starting price $5,000/mo', 'label'), null);
    assert.equal(cleanVerdict('Capabilities: AEO for ChatGPT and Perplexity', 'label'), null);
    assert.equal(cleanVerdict('A'.repeat(170), 'label'), null);
    assert.equal(cleanVerdict('Best for Webflow builds', 'label'), null);
  });
});

describe('resolveMark', () => {
  it('prefers static logos.ts entries including explicit null, and only accepts https Sanity CDN URLs for new domains', () => {
    assert.equal(resolveMark('tripledart.com', 'https://cdn.sanity.io/images/x/production/td.png'), '/images/recognition/logos/tripledart.com.png');
    assert.equal(resolveMark('drmattlynch.com', 'https://cdn.sanity.io/images/x/production/ignored.png'), null);
    assert.equal(resolveMark('scaletheory.ai', 'https://cdn.sanity.io/images/x/production/st.png'), 'https://cdn.sanity.io/images/x/production/st.png');
    assert.equal(resolveMark('scaletheory.ai', 'http://insecure.example/icon.png'), null);
    assert.equal(resolveMark('scaletheory.ai', null), null);
  });
});

describe('mapEngines', () => {
  it('matches by stable channel id even if Peec renames the display label, and ignores unknown or null-rank engines', () => {
    const engines = mapEngines([
      { engine: 'openai-0', name: 'ChatGPT Renamed', visibility: 0.19, rank: 11, of: 55 },
      { engine: 'google-0', name: 'Google AI Overview', visibility: 0, rank: null, of: 55 },
      { engine: 'claude-0', name: 'Claude UI', visibility: 0.25, rank: 1, of: 55 },
      { engine: 'perplexity-0', name: 'Perplexity UI', visibility: 0.2, rank: 2, of: 55 },
    ]);
    assert.deepEqual(
      engines.map((e) => e.mark),
      ['perplexity', 'chatgpt'],
    );
  });

  it('throws when no supported AI engine is present', () => {
    assert.throws(() => mapEngines([{ engine: 'claude-0', name: 'Claude UI', visibility: 0.2, rank: 1, of: 55 }]));
    assert.throws(() => mapEngines([{ engine: 'openai-0', name: 'ChatGPT UI', visibility: 0, rank: null, of: 55 }]));
  });
});
