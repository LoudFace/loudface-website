import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { parseJobReport } from '@/lib/site-check/model';
import { sendCheckDone } from '@/lib/site-check/mail';
import { finishCheck, getAccount } from '@/lib/site-check/store';

/**
 * Where loudface-spine's public-site-check job (jobs/public_site_check.py send()) hands over a finished or
 * failed check. Answers 2xx only once the result is stored, so the job retries anything else.
 */
function authorised(request: Request): boolean {
  const secret = process.env.SITE_CHECK_CALLBACK_SECRET;
  if (!secret) throw new Error('SITE_CHECK_CALLBACK_SECRET is not set');
  const given = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!authorised(request)) return NextResponse.json({ error: 'no' }, { status: 401 });
  let report;
  try {
    report = parseJobReport(await request.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'bad report' }, { status: 400 });
  }
  const done = await finishCheck(report);
  if (!done) return NextResponse.json({ ok: true, already: true });
  const account = await getAccount(done.accountId);
  if (!account) throw new Error(`check ${done.id} names no account`);
  // The result is stored; a mail outage must not make the job resend it, so the failure is only logged.
  await sendCheckDone(done, account.email).catch((err) => console.error('[site-check] report email failed', done.id, err));
  return NextResponse.json({ ok: true });
}
