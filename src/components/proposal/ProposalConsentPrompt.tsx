'use client';

import { useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  type ConsentValue,
  getStoredConsent,
  storeConsent,
  subscribeConsent,
} from '@/lib/consent';

interface ProposalConsentPromptProps {
  /** Server-derived from cf-ipcountry / x-vercel-ip-country: EEA/UK/CH -> true. */
  requiresConsent: boolean;
}

type ConsentSnapshot = ConsentValue | null | 'ssr';

const getClientSnapshot = (): ConsentSnapshot => getStoredConsent();
const getServerSnapshot = (): ConsentSnapshot => 'ssr';

/**
 * Minimal, print-hidden analytics consent prompt for private /p/<token> and /a/<token>
 * surfaces. Only appears for EEA/UK/CH readers who have not yet made a cookie choice
 * on loudface.co, giving them a clean GDPR opt-in path for ProposalAnalytics (PostHog)
 * without loading Meta Pixel or cluttering printed PDFs.
 */
export function ProposalConsentPrompt({ requiresConsent }: ProposalConsentPromptProps) {
  const choice = useSyncExternalStore(subscribeConsent, getClientSnapshot, getServerSnapshot);

  const accept = useCallback(() => storeConsent('granted'), []);
  const decline = useCallback(() => storeConsent('denied'), []);

  if (!requiresConsent || choice !== null) return null;

  return (
    <div
      data-print="hide"
      role="region"
      aria-label="Analytics consent"
      className="print:hidden fixed bottom-4 left-4 right-4 sm:right-auto sm:max-w-sm z-40 rounded-xl border border-surface-200 bg-white/95 backdrop-blur px-4 py-3 shadow-lg text-xs text-surface-700"
    >
      <p className="leading-relaxed">
        Allow basic document analytics so we know you received this page?{' '}
        <Link href="/cookies" className="text-surface-900 underline underline-offset-2">
          Cookie Policy
        </Link>
      </p>
      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={accept}
          className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-500 transition-colors cursor-pointer"
        >
          Allow
        </button>
        <button
          type="button"
          onClick={decline}
          className="rounded-lg border border-surface-200 px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-100 transition-colors cursor-pointer"
        >
          Decline
        </button>
      </div>
    </div>
  );
}
