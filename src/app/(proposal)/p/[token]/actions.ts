'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ACCESS_COOKIE_MAX_AGE,
  accessCodeMatches,
  checkRateLimit,
  clearAttempts,
  isProposalLive,
  recordFailedAttempt,
  signAccessCookie,
} from '@/lib/proposal-access';
import { INTERNAL_VIEWER_COOKIE, proposalCookieName } from '@/lib/proposal-token';
import { processPrivateDocUnlock } from '@/lib/private-doc-unlock';
import { notifySlackOfDocumentUnlock } from '@/lib/slack-notify';
import { fetchProposalContent, fetchProposalGate } from '@/sanity/lib/proposalsClient';

export interface UnlockState {
  error?: string;
}

export async function unlockProposal(
  _previous: UnlockState,
  formData: FormData
): Promise<UnlockState> {
  const token = String(formData.get('token') ?? '');
  const submittedCode = String(formData.get('code') ?? '');
  const [requestHeaders, cookieStore] = await Promise.all([headers(), cookies()]);

  const result = await processPrivateDocUnlock({
    surface: 'proposal',
    token,
    submittedCode,
    headers: requestHeaders,
    internalCookieValue: cookieStore.get(INTERNAL_VIEWER_COOKIE)?.value,
    cookieName: proposalCookieName,
    cookiePath: (t) => `/p/${t}`,
    redirectPath: (t) => `/p/${t}?unlocked=1`,
    checkRateLimit,
    recordFailedAttempt,
    clearAttempts,
    isLive: isProposalLive,
    codeMatches: accessCodeMatches,
    signCookie: signAccessCookie,
    fetchGate: fetchProposalGate,
    fetchMetadata: fetchProposalContent,
    notifyUnlock: notifySlackOfDocumentUnlock,
  });

  if (!result.ok) return { error: result.error };

  cookieStore.set(result.cookieName, result.cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    // Scoped to this proposal only: the cookie is useless on any other URL.
    path: result.cookiePath,
    maxAge: ACCESS_COOKIE_MAX_AGE,
  });

  // ?unlocked=1 tells the page this visit is the moment the gate opened, so
  // the analytics component can fire proposal_unlocked exactly once. The page
  // strips it from the URL after reading it.
  redirect(result.redirectTo);
}
