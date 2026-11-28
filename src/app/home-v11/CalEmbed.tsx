'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import {
  buildIntroCallConfig,
  CAL_BOOKING_LAYOUT,
  fetchClientIp,
  identifyCalBooking,
  INTRO_CALL_LINK,
} from '@/lib/cal-attribution';
import { readReferralTag } from '@/lib/referral-tag';

/**
 * The real Cal.com booker for the strategy call, inline in the closing section. Same event as the site-wide
 * booking modal (CalHandler); its own namespace so its UI settings do not leak into the modal.
 *
 * It mounts only when the closing section comes within 800px of the viewport: the booker pulls about 700 KB of
 * Cal.com documents, fonts and scripts, and every page with a closing stage would otherwise pay that on first load
 * (2026-09-26, found by Lighthouse before the v11 launch). Preserves incoming UTMs and Meta attribution
 * (fbp, fbc, ua, src, ip) so Meta-ad visitors who book on the main site still receive approval cards and Schedule
 * CAPI events, and stitches the anonymous PostHog session to the attendee's email on bookingSuccessful.
 */
const Cal = dynamic(() => import('@calcom/embed-react').then((m) => m.default || m), { ssr: false });

const NAMESPACE = 'home-v11-closing';

export function CalEmbed() {
  const ref = useRef<HTMLDivElement>(null);
  const [config, setConfig] = useState<Record<string, string> | null>(null);
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;

    const activate = () => {
      const tag = readReferralTag();
      void fetchClientIp().then((clientIp) => {
        if (cancelled) return;
        const currentPath = pathnameRef.current || window.location.pathname || '/';
        setConfig(
          buildIntroCallConfig(currentPath, clientIp, {
            theme: 'light',
            ...(tag ? { 'metadata[lf_tag]': tag } : {}),
          }),
        );
      });
    };

    if (typeof IntersectionObserver === 'undefined') {
      activate();
      return () => {
        cancelled = true;
      };
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          activate();
          io.disconnect();
        }
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!config) return;
    let off = false;
    (async () => {
      const { getCalApi } = await import('@calcom/embed-react');
      const cal = await getCalApi({ namespace: NAMESPACE });
      if (off) return;
      cal('ui', {
        hideEventTypeDetails: true,
        layout: CAL_BOOKING_LAYOUT,
        theme: 'light',
        cssVarsPerTheme: {
          light: { 'cal-brand': '#4f46e5', 'cal-border-booker': 'transparent', 'cal-border-booker-width': '0px' },
          dark: { 'cal-brand': '#4f46e5', 'cal-border-booker': 'transparent', 'cal-border-booker-width': '0px' },
        },
      });
      // Stitch anonymous lf_did session to attendee email (Cal namespaces are isolated from root window.Cal).
      cal('on', { action: 'bookingSuccessful', callback: identifyCalBooking });
    })();
    return () => {
      off = true;
    };
  }, [config]);

  return (
    <div ref={ref} style={{ width: '100%', height: '100%' }}>
      {config && (
        <Cal
          namespace={NAMESPACE}
          calLink={INTRO_CALL_LINK}
          style={{ width: '100%', height: '100%', overflow: 'auto' }}
          config={config}
        />
      )}
    </div>
  );
}
