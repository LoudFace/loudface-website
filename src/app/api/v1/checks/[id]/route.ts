import { NextResponse } from 'next/server';
import { unknownKey } from '@/lib/site-check/http';
import { publicCheck } from '@/lib/site-check/model';
import { accountForRequest, getCheck } from '@/lib/site-check/store';

/** GET /api/v1/checks/{id}: one of the account's checks, with its findings once finished. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const account = await accountForRequest(request);
  if (!account) return unknownKey();
  const check = await getCheck((await params).id);
  if (!check || check.accountId !== account.id) return NextResponse.json({ error: 'No such check.' }, { status: 404 });
  return NextResponse.json(publicCheck(check));
}
