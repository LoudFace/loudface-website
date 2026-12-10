import crypto from 'node:crypto';

/**
 * Signed account links (the emailed way into /site-check/account). No Redis and no server-only import, so the
 * rules are tested on their own (src/lib/__tests__/site-check-token.test.ts).
 */

export const ACCOUNT_LINK_DAYS = 7;

function secret(): string {
  const value = process.env.SITE_CHECK_SIGNING_SECRET;
  if (!value) throw new Error('SITE_CHECK_SIGNING_SECRET is not set');
  return value;
}

const sign = (payload: string) => crypto.createHmac('sha256', secret()).update(payload).digest('base64url');

export function accountLinkToken(accountId: string, now = Date.now()): string {
  const payload = `${accountId}.${now + ACCOUNT_LINK_DAYS * 86_400_000}`;
  return `${payload}.${sign(payload)}`;
}

/** The account id a link token was made for, if its signature holds and it has not run out. */
export function accountIdFromToken(token: unknown, now = Date.now()): string | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [accountId, expires, signature] = parts;
  const expected = Buffer.from(sign(`${accountId}.${expires}`));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  return Number(expires) > now ? accountId : null;
}
