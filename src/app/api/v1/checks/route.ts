import { NextResponse } from 'next/server';
import { extractClientIp } from '@/lib/client-ip';
import { readJsonObject, unknownKey } from '@/lib/site-check/http';
import { normaliseSite, publicCheck } from '@/lib/site-check/model';
import { HISTORY, LimitReached, accountChecks, accountForRequest, startCheck } from '@/lib/site-check/store';

/** The public API (docs at /site-check/docs). POST starts a check; GET lists the checks started with the key, newest first. */
export async function POST(request: Request) {
  const account = await accountForRequest(request);
  if (!account) return unknownKey();
  const body = await readJsonObject(request);
  const site = normaliseSite(body?.url);
  if (!site) return NextResponse.json({ error: 'url must be a website address, for example "acme.com".' }, { status: 400 });
  try {
    const check = await startCheck({ accountId: account.id, email: account.email, site, ip: extractClientIp(request.headers), source: 'api' });
    return NextResponse.json(publicCheck(check), { status: 202 });
  } catch (err) {
    if (err instanceof LimitReached) return NextResponse.json({ error: err.message }, { status: 429 });
    console.error('[site-check] api start failed', err);
    return NextResponse.json({ error: 'The check did not start. Please try again in a minute.' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const account = await accountForRequest(request);
  if (!account) return unknownKey();
  const params = new URL(request.url).searchParams;
  const limit = Math.max(1, Math.min(HISTORY, Number(params.get('limit')) || 25));
  const done = params.get('done') === 'true';
  const checks = (await accountChecks(account.id, HISTORY, 'api')).filter((c) => !done || c.status !== 'running').slice(0, limit);
  return NextResponse.json({ checks: checks.map(publicCheck) });
}
