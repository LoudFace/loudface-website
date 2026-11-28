import { NextResponse } from 'next/server';
import { extractClientIp } from '@/lib/client-ip';

/**
 * Returns the visitor's own IP so client-rendered Cal.com embeds (CalEmbed,
 * CalHandler) can forward metadata[ip] to /api/webhooks/cal for Meta CAPI
 * Schedule match quality — matching POST /api/apply without baking IPs into HTML.
 */
export async function GET(request: Request) {
  return NextResponse.json(
    { ip: extractClientIp(request.headers) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
