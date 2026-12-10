import { NextResponse } from 'next/server';
import { unknownKey } from '@/lib/site-check/http';
import { accountForRequest } from '@/lib/site-check/store';

/** GET /api/v1/me: who an API key belongs to (Zapier's connection test). */
export async function GET(request: Request) {
  const account = await accountForRequest(request);
  if (!account) return unknownKey();
  return NextResponse.json({ email: account.email });
}
