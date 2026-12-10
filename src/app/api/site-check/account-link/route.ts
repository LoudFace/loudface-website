import { NextResponse } from 'next/server';
import { extractClientIp } from '@/lib/client-ip';
import { readJsonObject } from '@/lib/site-check/http';
import { normaliseEmail } from '@/lib/site-check/model';
import { sendAccountLink } from '@/lib/site-check/mail';
import { LimitReached, accountForEmail, accountIdForEmail, takeLinkAllowance } from '@/lib/site-check/store';

/** "Email me my account link" (/site-check/account, /site-check/docs): the way to an API key without running a check first. */
export async function POST(request: Request) {
  const body = await readJsonObject(request);
  const email = normaliseEmail(body?.email);
  if (!email) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  try {
    const giveBack = await takeLinkAllowance(accountIdForEmail(email), extractClientIp(request.headers));
    try {
      const account = await accountForEmail(email);
      await sendAccountLink(account.id, email);
    } catch (err) {
      await giveBack().catch((e) => console.error('[site-check] give back failed', e));
      throw err;
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof LimitReached) return NextResponse.json({ error: err.message }, { status: 429 });
    console.error('[site-check] account link failed', err);
    return NextResponse.json({ error: 'We could not send the email. Please try again in a minute.' }, { status: 500 });
  }
}
