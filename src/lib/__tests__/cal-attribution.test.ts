import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalBookingConfig,
  buildIntroCallConfig,
  captureLandingAttribution,
  extractCalBookingAttendee,
  readSessionAttribution,
  resolveFbc,
} from '../cal-attribution';
import { GET as getClientIp } from '../../app/api/client-ip/route';

describe('buildCalBookingConfig', () => {
  const defaults = {
    utm_source: 'website',
    utm_medium: 'embed',
    utm_campaign: 'intro_call',
    utm_content: '/pricing',
  };

  it('keeps first touch independent of later campaigns and Meta cookies', () => {
    const config = buildCalBookingConfig({
      defaults, search: '?utm_source=facebook',
      cookieString: '_fbp=abc; lf_first_touch=gemini~ai~gemini.google.com~!services!seo-aeo',
    });
    assert.equal(config['metadata[first_touch_source]'], 'gemini');
    assert.equal(config['metadata[first_touch_channel]'], 'ai');
    assert.equal(config['metadata[first_touch_referrer]'], 'gemini.google.com');
    assert.equal(config['metadata[first_touch_path]'], '/services/seo-aeo');
    assert.equal(config['metadata[utm_source]'], 'facebook');
    assert.equal(config['metadata[fbp]'], 'abc');
  });

  it('uses browser referrer and path without a cookie, then honors an explicit source', () => {
    const location = { pathname: '/pricing', search: '', origin: 'https://www.loudface.co' };
    const browser = { location, navigator: { userAgent: 'test' } };
    const globals = Object.getOwnPropertyDescriptors(globalThis);
    try {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: browser });
      Object.defineProperty(globalThis, 'document', { configurable: true, value: {
        cookie: '', referrer: 'https://www.google.com/search?q=private',
      } });
      const config = buildIntroCallConfig('/pricing');
      assert.equal(config['metadata[first_touch_channel]'], 'search');
      assert.equal(config['metadata[first_touch_referrer]'], 'www.google.com');
      assert.equal(config['metadata[first_touch_path]'], '/pricing');
      location.search = '?utm_source=perplexity.ai';
      assert.equal(buildIntroCallConfig('/pricing')['metadata[first_touch_source]'], 'perplexity');
    } finally {
      for (const key of ['window', 'document'] as const) {
        if (globals[key]) Object.defineProperty(globalThis, key, globals[key]);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  it('preserves incoming Meta ad UTMs and attaches fbp, fbc, ua, src, ip, and extra fields', () => {
    const config = buildCalBookingConfig({
      defaults,
      search: '?utm_source=facebook&utm_medium=paid_social&utm_campaign=q4_aeo&utm_term=saas&fbclid=IwAR123',
      cookieString: '_fbp=fb.1.1700000000000.987654321',
      userAgent: 'Mozilla/5.0 TestBrowser',
      sourceUrl: 'https://www.loudface.co/pricing',
      clientIp: '203.0.113.42',
      nowMs: 1_700_000_123_000,
      extra: { theme: 'light', 'metadata[lf_tag]': 'arnel' },
    });

    assert.equal(config.utm_source, 'facebook');
    assert.equal(config.utm_medium, 'paid_social');
    assert.equal(config.utm_campaign, 'q4_aeo');
    assert.equal(config.utm_content, '/pricing');
    assert.equal(config.utm_term, 'saas');
    assert.equal(config['metadata[utm_source]'], 'facebook');
    assert.equal(config['metadata[utm_medium]'], 'paid_social');
    assert.equal(config['metadata[utm_campaign]'], 'q4_aeo');
    assert.equal(config['metadata[utm_content]'], '/pricing');
    assert.equal(config['metadata[utm_term]'], 'saas');
    assert.equal(config['metadata[fbp]'], 'fb.1.1700000000000.987654321');
    assert.equal(config['metadata[fbc]'], 'fb.1.1700000123000.IwAR123');
    assert.equal(config['metadata[lf_tag]'], 'arnel');
    assert.equal(config['metadata[ua]'], 'Mozilla/5.0 TestBrowser');
    assert.equal(config['metadata[src]'], 'https://www.loudface.co/pricing');
    assert.equal(config['metadata[ip]'], '203.0.113.42');
    assert.equal(config.theme, 'light');
  });

  it('uses session-stored UTMs and fbc after client-side navigation strips the landing query string', () => {
    const config = buildCalBookingConfig({
      defaults,
      search: '',
      cookieString: '',
      storedUtm: { utm_source: 'instagram', utm_medium: 'paid_social', utm_campaign: 'spring' },
      storedFbc: 'fb.1.1700000000000.storedClick',
    });

    assert.equal(config.utm_source, 'instagram');
    assert.equal(config.utm_medium, 'paid_social');
    assert.equal(config.utm_campaign, 'spring');
    assert.equal(config['metadata[fbc]'], 'fb.1.1700000000000.storedClick');
  });

  it('prefers the _fbc cookie over URL fbclid and stored fbc, and falls back to defaults for organic visitors', () => {
    assert.equal(
      resolveFbc({
        search: '?fbclid=fromQuery',
        cookieString: '_fbc=fb.1.1700000000000.fromCookie',
        storedFbc: 'fb.1.1700000000000.stored',
      }),
      'fb.1.1700000000000.fromCookie',
    );
    const config = buildCalBookingConfig({
      defaults,
      search: '?fbclid=fromQuery',
      cookieString: '_fbc=fb.1.1700000000000.fromCookie',
    });

    assert.equal(config.utm_source, 'website');
    assert.equal(config.utm_medium, 'embed');
    assert.equal(config.utm_campaign, 'intro_call');
    assert.equal(config.utm_content, '/pricing');
    assert.equal(config['metadata[fbc]'], 'fb.1.1700000000000.fromCookie');
    assert.equal('metadata[ip]' in config, false);
  });

  it('does not let a stale _fbc cookie turn a cookie-free ChatGPT visit into paid', () => {
    const config = buildCalBookingConfig({
      defaults: { utm_source: 'website', utm_medium: 'embed', utm_campaign: 'intro_call', utm_content: '/pricing' },
      search: '?utm_source=chatgpt',
      cookieString: '_fbc=fb.1.1700000000000.old',
    });
    assert.equal(config['metadata[first_touch_source]'], 'chatgpt');
    assert.equal(config['metadata[first_touch_channel]'], 'ai');
  });
});

describe('captureLandingAttribution session persistence', () => {
  it('captures landing UTMs and fbclid into sessionStorage and preserves them across clean-URL navigation', () => {
    const store = new Map<string, string>();
    const prevWindow = globalThis.window;
    const fakeWindow = {
      location: { search: '?utm_source=facebook&utm_medium=paid_social&fbclid=click99' },
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    };
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true });

    try {
      const landed = captureLandingAttribution(1_700_000_000_000);
      assert.deepEqual(landed.utm, { utm_source: 'facebook', utm_medium: 'paid_social' });
      assert.equal(landed.fbc, 'fb.1.1700000000000.click99');

      // Simulate client-side navigation to /pricing (empty search string)
      fakeWindow.location.search = '';
      const afterNav = captureLandingAttribution(1_700_000_005_000);
      assert.deepEqual(afterNav.utm, { utm_source: 'facebook', utm_medium: 'paid_social' });
      assert.equal(afterNav.fbc, 'fb.1.1700000000000.click99');
      assert.deepEqual(readSessionAttribution(), afterNav);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
      }
    }
  });
});

describe('extractCalBookingAttendee', () => {
  it('normalizes email and trims name from a bookingSuccessful event', () => {
    const attendee = extractCalBookingAttendee({
      detail: {
        data: {
          booking: {
            attendees: [{ email: '  Jane@Acme.COM ', name: ' Jane Doe ' }],
          },
        },
      },
    });
    assert.deepEqual(attendee, { email: 'jane@acme.com', name: 'Jane Doe' });
  });

  it('returns null on missing or non-object payloads', () => {
    for (const bad of [null, undefined, 'str', {}, { detail: { data: { booking: { attendees: [{ name: 'No Email' }] } } } }]) {
      assert.equal(extractCalBookingAttendee(bad), null);
    }
  });
});

describe('GET /api/client-ip', () => {
  it('prefers cf-connecting-ip, then x-vercel-forwarded-for, then last x-forwarded-for entry', async () => {
    const resCf = await getClientIp(
      new Request('https://www.loudface.co/api/client-ip', {
        headers: {
          'cf-connecting-ip': '203.0.113.5',
          'x-forwarded-for': '198.51.100.1, 198.51.100.2',
        },
      }),
    );
    assert.equal(resCf.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await resCf.json(), { ip: '203.0.113.5' });

    // Spoofed front of x-forwarded-for is ignored; last entry wins.
    const resXff = await getClientIp(
      new Request('https://www.loudface.co/api/client-ip', {
        headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.99' },
      }),
    );
    assert.deepEqual(await resXff.json(), { ip: '203.0.113.99' });

    // Malformed header returns null.
    const resBad = await getClientIp(
      new Request('https://www.loudface.co/api/client-ip', {
        headers: { 'cf-connecting-ip': '<script>alert(1)</script>' },
      }),
    );
    assert.deepEqual(await resBad.json(), { ip: null });
  });
});
