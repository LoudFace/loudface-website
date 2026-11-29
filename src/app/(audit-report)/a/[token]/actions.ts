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
import { auditCookieName, INTERNAL_VIEWER_COOKIE } from '@/lib/proposal-token';
import { processPrivateDocUnlock } from '@/lib/private-doc-unlock';
import { notifySlackOfDocumentUnlock } from '@/lib/slack-notify';
import { fetchAuditContent, fetchAuditGate } from '@/sanity/lib/proposalsClient';

export interface UnlockState {
  error?: string;
}

export async function unlockAudit(
  _previous: UnlockState,
  formData: FormData
): Promise<UnlockState> {
  const token = String(formData.get('token') ?? '');
  const submittedCode = String(formData.get('code') ?? '');
  const [requestHeaders, cookieStore] = await Promise.all([headers(), cookies()]);

  const result = await processPrivateDocUnlock({
    surface: 'audit',
    token,
    submittedCode,
    headers: requestHeaders,
    internalCookieValue: cookieStore.get(INTERNAL_VIEWER_COOKIE)?.value,
    // Namespaced so an audit and a proposal sharing an IP do not share a counter.
    rateKeyPrefix: 'audit',
    cookieName: auditCookieName,
    cookiePath: (t) => `/a/${t}`,
    redirectPath: (t) => `/a/${t}?unlocked=1`,
    checkRateLimit,
    recordFailedAttempt,
    clearAttempts,
    isLive: isProposalLive,
    codeMatches: accessCodeMatches,
    signCookie: signAccessCookie,
    fetchGate: fetchAuditGate,
    fetchMetadata: fetchAuditContent,
    notifyUnlock: notifySlackOfDocumentUnlock,
  });

  if (!result.ok) return { error: result.error };

  cookieStore.set(result.cookieName, result.cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    // Scoped to this audit only: the cookie is useless on any other URL.
    path: result.cookiePath,
    maxAge: ACCESS_COOKIE_MAX_AGE,
  });

  redirect(result.redirectTo);
}
