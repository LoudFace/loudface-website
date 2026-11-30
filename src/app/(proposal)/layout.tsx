import type { Metadata } from 'next';
import '../globals.css';
import './proposal.css';

/**
 * (proposal) layout — the chrome-free surface behind /p/<token>.
 *
 * No header, no footer, no Cal embed, no Meta Pixel, no cookie consent popup:
 * a proposal is a private document, not a marketing page. Reading telemetry
 * runs through a cookieless first-party server beacon (/p/<token>/telemetry)
 * authorized by the proposal access cookie, matching unlockProposal().
 *
 * The route group is not part of the URL — (proposal)/p/[token] serves
 * /p/<token>.
 */

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function ProposalLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="proposal-surface font-sans antialiased bg-surface-50 text-surface-950 min-h-screen">
      {children}
    </div>
  );
}
