import type { Metadata } from 'next';
import { headers } from 'next/headers';
import '../globals.css';
import './proposal.css';
import { ProposalConsentPrompt } from '@/components/proposal/ProposalConsentPrompt';
import { countryRequiresConsent, readRequestCountry } from '@/lib/consent';

/**
 * (proposal) layout — the chrome-free surface behind /p/<token>.
 *
 * No header, no footer, no Cal embed, no Meta Pixel: a proposal is a
 * document, not a marketing page. For EEA/UK/CH readers who have not yet made
 * a cookie choice on loudface.co, ProposalConsentPrompt offers a minimal,
 * print-hidden opt-in for PostHog reading telemetry; server-side unlock alerts
 * run independently in unlockProposal().
 *
 * The route group is not part of the URL — (proposal)/p/[token] serves
 * /p/<token>.
 */

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function ProposalLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const requestHeaders = await headers();
  const consentRequired = countryRequiresConsent(readRequestCountry(requestHeaders));

  return (
    <div
      className="proposal-surface font-sans antialiased bg-surface-50 text-surface-950 min-h-screen"
      data-lf-cr={consentRequired ? '1' : '0'}
    >
      {children}
      <ProposalConsentPrompt requiresConsent={consentRequired} />
    </div>
  );
}
