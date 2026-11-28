/** Valid IPv4 or IPv6 literal, used both for proxy-header extraction and Meta CAPI validation. */
export const IP_PATTERN = /^[0-9a-fA-F:.]{3,45}$/;

/**
 * Extract the non-spoofable client IP from trusted proxy headers.
 *
 * Precedence:
 * 1. `cf-connecting-ip` (Cloudflare fronts www.loudface.co)
 * 2. `x-vercel-forwarded-for` first entry (Vercel's non-spoofable header)
 * 3. `x-real-ip`
 * 4. `x-forwarded-for` LAST entry (Vercel appends the real client IP at the end;
 *    the front of the chain is attacker-controlled)
 */
export function extractClientIp(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for');
  const forwardedLast = forwarded?.split(',').pop();
  const candidates = [
    headers.get('cf-connecting-ip'),
    headers.get('x-vercel-forwarded-for')?.split(',')[0],
    headers.get('x-real-ip'),
    forwardedLast,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed && IP_PATTERN.test(trimmed)) return trimmed;
  }
  return null;
}
