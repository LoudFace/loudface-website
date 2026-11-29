/**
 * Shared private-document unlock logic for /p/<token> and /a/<token>.
 * Kept free of `server-only` / Next.js route imports so every security and
 * telemetry branch (IP extraction, rate limiting, internal-viewer suppression,
 * Slack unlock alert) can be exercised directly in unit tests.
 */

import { extractClientIp } from './client-ip';
import { readRequestCountry } from './consent';
import {
  INTERNAL_VIEWER_COOKIE,
  isValidProposalToken,
  type DocumentSurface,
} from './proposal-token';
import type { DocumentUnlockNotification } from './slack-notify';

export interface PrivateDocGate {
  accessCode: string;
  validUntil: string;
  status: 'draft' | 'sent' | 'accepted' | 'expired';
}

export interface PrivateDocMetadata {
  clientName?: string;
  preparedFor?: string[];
  readerEmail?: string;
}

export interface PrivateDocUnlockConfig {
  surface: DocumentSurface;
  token: string;
  submittedCode: string;
  headers: Pick<Headers, 'get'>;
  internalCookieValue: string | undefined;
  rateKeyPrefix?: string;
  cookieName: (token: string) => string;
  cookiePath: (token: string) => string;
  redirectPath: (token: string) => string;
  checkRateLimit: (key: string) => { allowed: boolean };
  recordFailedAttempt: (key: string) => void;
  clearAttempts: (key: string) => void;
  isLive: (gate: PrivateDocGate) => boolean;
  codeMatches: (submitted: string, expected: string) => boolean;
  signCookie: (token: string, accessCode: string) => string;
  fetchGate: (token: string) => Promise<PrivateDocGate | null>;
  fetchMetadata: (token: string) => Promise<PrivateDocMetadata | null>;
  notifyUnlock: (doc: DocumentUnlockNotification) => Promise<boolean>;
}

export type PrivateDocUnlockResult =
  | { ok: false; error: string }
  | {
      ok: true;
      cookieName: string;
      cookieValue: string;
      cookiePath: string;
      redirectTo: string;
      notified: boolean;
    };

/** Same wording for every failure so the gate never becomes a token existence oracle. */
export const GENERIC_UNLOCK_FAILURE = 'That code did not work. Check the email it came in.';

export async function processPrivateDocUnlock(
  config: PrivateDocUnlockConfig,
): Promise<PrivateDocUnlockResult> {
  const { token, submittedCode } = config;
  if (!isValidProposalToken(token)) return { ok: false, error: GENERIC_UNLOCK_FAILURE };
  if (!submittedCode.trim()) return { ok: false, error: 'Enter the access code.' };

  const ip = extractClientIp(config.headers as Headers) ?? 'unknown';
  const rateKey = config.rateKeyPrefix ? `${config.rateKeyPrefix}:${token}:${ip}` : `${token}:${ip}`;

  if (!config.checkRateLimit(rateKey).allowed) {
    return { ok: false, error: 'Too many tries. Wait 15 minutes, then try again.' };
  }

  const gate = await config.fetchGate(token);
  if (!gate || !config.isLive(gate) || !config.codeMatches(submittedCode, gate.accessCode)) {
    config.recordFailedAttempt(rateKey);
    return { ok: false, error: GENERIC_UNLOCK_FAILURE };
  }

  config.clearAttempts(rateKey);

  let notified = false;
  if (config.internalCookieValue !== '1') {
    const meta = await config.fetchMetadata(token);
    notified = await config.notifyUnlock({
      surface: config.surface,
      token,
      clientName: meta?.clientName,
      readerName: meta?.preparedFor?.[0],
      readerEmail: meta?.readerEmail,
      country: readRequestCountry(config.headers),
    });
  }

  return {
    ok: true,
    cookieName: config.cookieName(token),
    cookieValue: config.signCookie(token, gate.accessCode),
    cookiePath: config.cookiePath(token),
    redirectTo: config.redirectPath(token),
    notified,
  };
}

export { INTERNAL_VIEWER_COOKIE };
