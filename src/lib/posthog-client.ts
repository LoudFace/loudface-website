import type { PostHog } from 'posthog-js';
import {
  getStoredConsent,
  hasGPCSignal,
  POSTHOG_MEMORY_MODE,
  POSTHOG_MODE_ATTR,
  regionRequiresConsent,
  resolvePostHogMode,
} from './consent';

const HOMEPAGE_HERO_FLAG = 'homepage-hero-argument';

/**
 * Single source of truth for client-side PostHog initialization.
 *
 * posthog-js (~56 KB gzipped) stays out of the initial bundle: callers get it
 * via this dynamic-import helper, either deferred to first user interaction
 * (PostHogProvider) or on demand at the moment an event must be captured
 * (form submits). Both paths share one init, so events are never silently
 * dropped on pages where the interaction-deferred provider hasn't run —
 * e.g. a direct visit to /audit, which lives outside the (site) layout.
 */

let posthogPromise: Promise<PostHog | null> | null = null;

/** True once ensurePostHog() has been called (init requested or completed). */
export function isPostHogRequested(): boolean {
  return posthogPromise !== null;
}

/**
 * Load and initialize posthog-js exactly once. Resolves to the shared
 * PostHog instance, or null when no key is configured (local dev).
 */
export function ensurePostHog(): Promise<PostHog | null> {
  if (typeof window === 'undefined' || !process.env.NEXT_PUBLIC_POSTHOG_KEY) {
    return Promise.resolve(null);
  }

  // Consent / persistence policy — every caller (provider, form submits) funnels
  // through here. Deliberately NOT cached when disabled: the next call after the
  // visitor grants consent (or navigates to a cookieless memory surface like /audit)
  // initializes normally.
  const mode = resolvePostHogMode({
    storedConsent: getStoredConsent(),
    gpc: hasGPCSignal(),
    regionRequiresConsent: regionRequiresConsent(),
    allowMemoryOnly:
      typeof document !== 'undefined' &&
      document.querySelector(`[${POSTHOG_MODE_ATTR}="${POSTHOG_MEMORY_MODE}"]`) !== null,
  });
  if (!posthogPromise && mode === 'disabled') {
    return Promise.resolve(null);
  }

  if (!posthogPromise) {
    const memoryOnly = mode === 'memory';
    posthogPromise = import('posthog-js').then(({ default: posthog }) => {
      if (!posthog.__loaded) {
        // The proxy creates this ID before the server renders the homepage.
        // Bootstrap prevents browser events from splitting onto a second user.
        // The homepage also exposes the exact variant from its initial HTML so
        // the browser records the server's choice instead of evaluating again.
        const distinctId = memoryOnly
          ? undefined
          : document.querySelector('[data-lf-did]')?.getAttribute('data-lf-did') || undefined;
        const heroVariantValue = document.querySelector('[data-lf-hv]')?.getAttribute('data-lf-hv');
        const heroVariant =
          heroVariantValue === 'control' || heroVariantValue === 'test' ? heroVariantValue : undefined;
        const bootstrappedHeroVariant = distinctId && heroVariant ? heroVariant : undefined;

        posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY!, {
          api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
          ui_host: 'https://us.posthog.com',
          ...(memoryOnly ? { persistence: 'memory' as const } : {}),
          bootstrap: distinctId
            ? {
                distinctID: distinctId,
                featureFlags: bootstrappedHeroVariant
                  ? { [HOMEPAGE_HERO_FLAG]: bootstrappedHeroVariant }
                  : undefined,
              }
            : undefined,
          capture_pageview: false,
          capture_pageleave: true,
          // 'always', not 'identified_only' for consented/opt-out sessions so
          // $initial_referring_domain populates on first touch; cookieless memory
          // sessions stay 'identified_only' to avoid per-reload anonymous profiles.
          person_profiles: memoryOnly ? 'identified_only' : 'always',
          // Session recording is deliberately NOT configured here. PostHog's own
          // project settings own that policy — duplicating the switch in code made
          // the dashboard lie about whether recording was running.
        });

        // Reading the bootstrapped flag once emits the browser-side exposure.
        // posthog-js refuses to initialize for user agents on its maintained bot
        // blocklist, which keeps crawlers out of the experiment participant count.
        if (bootstrappedHeroVariant) {
          posthog.getFeatureFlag(HOMEPAGE_HERO_FLAG);
        }
      }
      return posthog;
    });
  }

  return posthogPromise;
}
