import { it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { classifyFirstTouch, parseFirstTouch, serializeFirstTouch, FIRST_TOUCH_COOKIE } from '../first-touch';

it('classifies provider domains and subdomains, including Google AI before Google search', () => {
  for (const [channel, mapping] of Object.entries({
    ai: { chatgpt: ['chatgpt.com', 'chat.openai.com'], perplexity: ['perplexity.ai'], claude: ['claude.ai'],
      gemini: ['gemini.google.com', 'bard.google.com', 'notebooklm.google.com', 'aistudio.google.com'], copilot: ['copilot.microsoft.com'], grok: ['grok.com'] },
    search: { google: ['google.com', 'google.co.uk'], bing: ['bing.com'], duckduckgo: ['duckduckgo.com'], yahoo: ['search.yahoo.com'] },
    social: { x: ['t.co', 'x.com', 'twitter.com'], linkedin: ['linkedin.com', 'lnkd.in'], youtube: ['youtube.com', 'youtu.be'],
      reddit: ['reddit.com'], quora: ['quora.com'], meta: ['facebook.com', 'instagram.com', 'l.instagram.com'] },
  })) {
    for (const [source, domains] of Object.entries(mapping)) {
      for (const domain of domains) {
        const host = domain.startsWith('gemini.') || domain.startsWith('bard.') || domain.startsWith('notebooklm.') || domain.startsWith('aistudio.') || domain.startsWith('search.') || domain.startsWith('chat.') || domain.startsWith('copilot.') || domain.startsWith('l.')
          ? domain : 'www.' + domain;
        const touch = classifyFirstTouch('https://' + host + '/?q=private', null, '/pricing?name=private');
        assert.deepEqual(touch, { source, channel, referrerHost: host, landingPath: '/pricing' });
        assert.deepEqual(parseFirstTouch(serializeFirstTouch(touch)), touch);
        assert.equal(classifyFirstTouch(null, domain, '/')?.source, source);
      }
    }
  }
  // Non-search Google workspace subdomains are referrals, never Google search.
  assert.deepEqual(
    classifyFirstTouch('https://docs.google.com/document/d/abc', null, '/pricing'),
    { source: 'docs.google.com', channel: 'referral', referrerHost: 'docs.google.com', landingPath: '/pricing' },
  );
  // Paid ad clicks classify as paid (including hyphenated mediums and bare gclid/fbclid).
  assert.deepEqual(
    classifyFirstTouch('https://www.facebook.com/', 'facebook', '/apply', { utmMedium: 'paid_social', clickId: 'fbclid' }),
    { source: 'meta', channel: 'paid', referrerHost: 'www.facebook.com', landingPath: '/apply' },
  );
  assert.deepEqual(
    classifyFirstTouch('https://www.linkedin.com/', 'linkedin', '/pricing', { utmMedium: 'paid-social' }),
    { source: 'linkedin', channel: 'paid', referrerHost: 'www.linkedin.com', landingPath: '/pricing' },
  );
  assert.deepEqual(
    classifyFirstTouch(null, null, '/pricing', { clickId: 'gclid' }),
    { source: 'google', channel: 'paid', landingPath: '/pricing' },
  );
  assert.deepEqual(
    classifyFirstTouch(null, null, '/pricing', { clickId: 'fbclid' }),
    { source: 'meta', channel: 'paid', landingPath: '/pricing' },
  );
  // Explicit organic_social stays social even when Meta appends fbclid.
  assert.deepEqual(
    classifyFirstTouch('https://www.facebook.com/', 'facebook', '/pricing', { utmMedium: 'organic_social', clickId: 'fbclid' }),
    { source: 'meta', channel: 'social', referrerHost: 'www.facebook.com', landingPath: '/pricing' },
  );
  // Phone-like hyphenated utm_source is rejected.
  assert.equal(classifyFirstTouch(null, '415-555-0199', '/pricing'), undefined);
  assert.equal(parseFirstTouch('415-555-0199~referral~~!pricing'), undefined);
  // Unknown clean utm_source without referrer is preserved as referral.
  assert.deepEqual(
    classifyFirstTouch(null, 'newsletter', '/blog/test'),
    { source: 'newsletter', channel: 'referral', landingPath: '/blog/test' },
  );
});

it('rejects local, private and malformed data and bounds referrals', () => {
  for (const ref of ['https://loudface.co', 'https://www.loudface.co', 'http://localhost:3000', 'http://127.0.0.1', 'bad']) {
    assert.equal(classifyFirstTouch(ref, null, '/'), undefined);
  }
  for (const raw of ['%EF%', 'bad', 'abc~ai~~!a@b.co', 'chatgpt~ai~~!p!secret', 'a'.repeat(201)]) {
    assert.equal(parseFirstTouch(raw), undefined);
  }
  const touch = classifyFirstTouch('https://www.chatgpt.com.example.org/q', null, '/fb/private')!;
  assert.deepEqual(touch, { source: 'chatgpt.com.example.org', channel: 'referral', referrerHost: 'www.chatgpt.com.example.org', landingPath: '/fb' });
  const long = classifyFirstTouch('https://' + 'a'.repeat(55) + '.example.example.org', null, '/blog' + '/abc'.repeat(50))!;
  assert.equal(long.source.length, 64);
  assert.ok(serializeFirstTouch(long).length <= 200);
  assert.ok(parseFirstTouch(serializeFirstTouch(long)));
});

it('sets the first cookie once and keeps it on later campaigns', async t => {
  const previous = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
  process.env.NEXT_PUBLIC_SANITY_PROJECT_ID ??= 'test-project';
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
  });
  const { default: proxy } = await import('../../proxy');
  const url = 'https://www.loudface.co/pricing?utm_source=chatgpt';
  const first = proxy(new NextRequest(url)).cookies.get(FIRST_TOUCH_COOKIE)!;
  assert.equal(first.maxAge, 2592000);
  assert.equal(first.secure, true);
  assert.equal(first.sameSite, 'lax');
  assert.equal(first.path, '/');
  assert.equal(parseFirstTouch(first.value)?.source, 'chatgpt');
  const next = proxy(new NextRequest(url.replace('chatgpt', 'google'), {
    headers: { cookie: FIRST_TOUCH_COOKIE + '=' + first.value },
  }));
  assert.equal(next.cookies.has(FIRST_TOUCH_COOKIE), false);
  // A corrupted existing cookie is replaced cleanly on the next external visit.
  const healed = proxy(new NextRequest(url, {
    headers: { cookie: FIRST_TOUCH_COOKIE + '=corrupted-value' },
  }));
  assert.equal(parseFirstTouch(healed.cookies.get(FIRST_TOUCH_COOKIE)?.value)?.source, 'chatgpt');
});
