'use client';

import { useEffect } from 'react';
import type { ProposalTelemetryEvent, ProposalTelemetryState } from '@/lib/proposal-telemetry';
import { INTERNAL_VIEWER_COOKIE, type DocumentSurface } from '@/lib/proposal-token';

/**
 * Cookieless first-party proposal & audit telemetry.
 *
 * Knowing whether a proposal was opened, how far the reader got, and whether
 * they reached the price is the main reason this surface exists at all.
 *
 * Events: proposal_opened, proposal_unlocked, proposal_pricing_viewed,
 * proposal_section_viewed (and audit_opened, audit_unlocked, audit_section_viewed
 * when surface="audit").
 *
 * Transport: sends lightweight JSON beacons to `/<p|a>/<token>/telemetry`, which
 * verifies the httpOnly access cookie on the server, loads reader identity directly
 * from the private Sanity dataset, and forwards to PostHog server-side. No third-party
 * scripts load and no analytics cookies are written — no consent banner needed.
 *
 * Our own opens: visiting any proposal or audit link once with `?internal=1` sets
 * a year-long `lf_internal=1` cookie; both this component and the server endpoint
 * suppress telemetry for that browser. Renders no DOM.
 */

const FLUSH_DELAY_MS = 500;

interface ProposalAnalyticsProps {
  token: string;
  /** Event prefix. Defaults to "proposal". */
  surface?: DocumentSurface;
  state: ProposalTelemetryState;
  /** True on the single render right after a correct code was entered. */
  justUnlocked?: boolean;
}

function sendBeaconPayload(endpoint: string, payload: string, useSendBeacon: boolean): void {
  if (useSendBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const queued = navigator.sendBeacon(endpoint, new Blob([payload], { type: 'application/json' }));
    if (queued) return;
  }
  void fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: payload,
    credentials: 'same-origin',
    keepalive: true,
  }).catch(() => {
    // Telemetry must never surface a runtime error to a prospect reading a proposal.
  });
}

export function ProposalAnalytics({
  token,
  surface = 'proposal',
  state,
  justUnlocked,
}: ProposalAnalyticsProps) {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    // Tidy the URL whether or not telemetry fires.
    if (justUnlocked) {
      const url = new URL(window.location.href);
      url.searchParams.delete('unlocked');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }

    // Mark this browser as internal when asked, then read the mark.
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.get('internal') === '1') {
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${INTERNAL_VIEWER_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax${secure}`;
      currentUrl.searchParams.delete('internal');
      window.history.replaceState(null, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
    }
    const internal = new RegExp(`(?:^|;\\s*)${INTERNAL_VIEWER_COOKIE}=1(?:;|$)`).test(document.cookie);
    if (internal) return;

    const endpoint = `/${surface === 'audit' ? 'a' : 'p'}/${encodeURIComponent(token)}/telemetry`;
    const initialEvents: ProposalTelemetryEvent[] = [{ kind: 'opened' }];
    if (justUnlocked && state === 'unlocked') {
      initialEvents.push({ kind: 'unlocked' });
    }
    sendBeaconPayload(endpoint, JSON.stringify({ state, events: initialEvents }), false);

    if (state !== 'unlocked' || typeof IntersectionObserver === 'undefined') return;

    const seen = new Set<string>();
    let pricingFired = false;
    let pending: ProposalTelemetryEvent[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const flush = (useSendBeacon: boolean) => {
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pending.length === 0) return;
      const batch = pending;
      pending = [];
      sendBeaconPayload(endpoint, JSON.stringify({ state, events: batch }), useSendBeacon);
    };

    const enqueue = (event: ProposalTelemetryEvent) => {
      pending.push(event);
      if (flushTimer === null) {
        flushTimer = setTimeout(() => flush(false), FLUSH_DELAY_MS);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const element = entry.target as HTMLElement;
          const name = element.dataset.proposalSection || element.id;
          if (!name || seen.has(name)) continue;
          seen.add(name);
          observer.unobserve(element);

          enqueue({
            kind: 'section_viewed',
            section: name,
            ...(element.dataset.proposalType ? { sectionType: element.dataset.proposalType } : {}),
          });

          if (element.dataset.proposalPricing !== undefined && !pricingFired) {
            pricingFired = true;
            enqueue({ kind: 'pricing_viewed', section: name });
          }
        }
      },
      // A third of the block on screen is a read, not a scroll-past.
      { threshold: 0.34 },
    );

    document
      .querySelectorAll<HTMLElement>('[data-proposal-section]')
      .forEach((element) => observer.observe(element));

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush(true);
    };
    const onPageHide = () => flush(true);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      flush(true);
    };
  }, [token, surface, state, justUnlocked]);

  return null;
}
