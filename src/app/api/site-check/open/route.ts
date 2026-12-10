import { NextResponse, type NextRequest } from 'next/server';
import { accountIdFromToken } from '@/lib/site-check/token';

const SEVEN_DAYS_S = 7 * 86_400;

/** The emailed account link lands here: the signed token moves into a cookie so it never sits in a page URL. */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('t');
  const response = NextResponse.redirect(new URL('/site-check/account', request.url), 303);
  if (token && accountIdFromToken(token)) {
    response.cookies.set('sc_account', token, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SEVEN_DAYS_S });
  }
  return response;
}
