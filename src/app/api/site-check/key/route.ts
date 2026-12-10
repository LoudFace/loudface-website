import { NextResponse, type NextRequest } from 'next/server';
import { SITE_ORIGIN } from '@/lib/agent-policy';
import { getAccount, issueApiKey } from '@/lib/site-check/store';
import { accountIdFromToken } from '@/lib/site-check/token';

/** The account page's "Make a new API key": shown once, and the old key stops working. */
export async function POST(request: NextRequest) {
  // The cookie authenticates this call, so only the account page's own JSON post may make a key.
  const origin = request.headers.get('origin');
  const sameOrigin = origin !== null && (origin === new URL(request.url).origin || origin === SITE_ORIGIN);
  if (!sameOrigin || !(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return NextResponse.json({ error: 'This request did not come from the account page.' }, { status: 403 });
  }
  const accountId = accountIdFromToken(request.cookies.get('sc_account')?.value);
  const account = accountId ? await getAccount(accountId) : null;
  if (!account) return NextResponse.json({ error: 'This link has run out. Ask for a new one below.' }, { status: 401 });
  return NextResponse.json({ apiKey: await issueApiKey(account) });
}
