import { NextResponse } from 'next/server';
import { extractClientIp } from '@/lib/client-ip';
import { readJsonObject } from '@/lib/site-check/http';
import { normaliseEmail, normaliseSite } from '@/lib/site-check/model';
import { LimitReached, accountIdForEmail, startCheck } from '@/lib/site-check/store';

/** The landing page's form (/site-check): start a check for an email. The report link is emailed when it is done. */
export async function POST(request: Request) {
  const body = await readJsonObject(request);
  const site = normaliseSite(body?.site);
  const email = normaliseEmail(body?.email);
  if (!site) return NextResponse.json({ error: 'Enter your website’s address, for example acme.com.' }, { status: 400 });
  if (!email) return NextResponse.json({ error: 'Enter a work email we can send the report to.' }, { status: 400 });
  try {
    const check = await startCheck({ accountId: accountIdForEmail(email), email, site, ip: extractClientIp(request.headers), source: 'web' });
    return NextResponse.json({ id: check.id });
  } catch (err) {
    if (err instanceof LimitReached) return NextResponse.json({ error: err.message }, { status: 429 });
    console.error('[site-check] start failed', err);
    return NextResponse.json({ error: 'The check did not start. Please try again in a minute.' }, { status: 500 });
  }
}
