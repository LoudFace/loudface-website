import "../globals.css";
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { PostHogProvider } from '@/components/PostHogProvider';
import { CalHandler } from '@/components/CalHandler';
import { countryRequiresConsent, POSTHOG_MEMORY_MODE, readRequestCountry } from '@/lib/consent';
import { SiteHeader } from '@/components/SiteChrome';
import { getNavContent } from '@/lib/content-utils';
import { getNavV11Data } from '../home-v11/nav-data';

/**
 * (audit) Layout
 * The audit tool: the start page (/audit), the progress screen and the report (/audit/<id>), and the demo report.
 * Since the v11 switch (2026-09-26) these are light pages under the v11 site header (the same SiteHeader the (site)
 * layout draws, with the v11 menus), with no site footer: the report closes on its own booking stage. The route
 * group still sits apart from (site), so the audit keeps its own trackers setup: no consent banner and no Meta Pixel
 * here, as before.
 *
 * Cal.com IS mounted: the header CTA and the report's booking stage use the same data-cal-trigger contract as the
 * rest of the site, so CalHandler is mounted here as in (site)/layout.tsx. It loads Cal.com itself, on a booking click
 * or the first interaction after page load.
 *
 * PostHogProvider IS mounted: without it, posthog-js never initializes on /audit and /audit/[id], so form submits and
 * pageviews on this route group are invisible. It renders no UI and lazy-loads on first interaction.
 *
 * Imports globals.css explicitly because it's no longer in the root layout.
 */

export const metadata: Metadata = {
  title: {
    default: 'AI Visibility Audit | LoudFace',
    template: '%s | LoudFace',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AuditLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Consent region flag (data-lf-cr) + cookieless memory-only fallback
  // (data-lf-ph-mode="memory") so /audit and /audit/[id] funnel/CTA engagement
  // stays measurable for EEA/UK/CH visitors without a cookie banner or any
  // device cookies/localStorage.
  const requestHeaders = await headers();
  const consentRequired = countryRequiresConsent(readRequestCountry(requestHeaders));

  // The v11 menus, built as in (site)/layout (home-v11/nav-data.ts).
  const [navContent, navV11] = await Promise.all([getNavContent(), getNavV11Data()]);

  return (
    <PostHogProvider>
      <div
        className="font-sans antialiased overflow-x-clip"
        data-lf-cr={consentRequired ? '1' : '0'}
        data-lf-ph-mode={POSTHOG_MEMORY_MODE}
      >
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <SiteHeader navContent={navContent} navV11={navV11} />
        <main id="main-content">{children}</main>
      </div>

      {/* Cal.com booking modal handler — loads Cal.com lazily and listens for [data-cal-trigger] clicks (CTASlide) */}
      <CalHandler />
    </PostHogProvider>
  );
}
