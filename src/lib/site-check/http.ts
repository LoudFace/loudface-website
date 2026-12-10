import { NextResponse } from 'next/server';

/** The request's JSON body, only when it is an object; null for anything else (bad JSON, an array, null, a number). */
export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  return Object.fromEntries(Object.entries(body));
}

export const unknownKey = () => NextResponse.json({ error: 'Missing or unknown API key.' }, { status: 401 });
