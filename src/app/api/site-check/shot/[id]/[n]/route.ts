import { getCheck } from '@/lib/site-check/store';

/**
 * A finding's screenshot, served through the website: the job's signed link names the Spine's storage host,
 * which the report and the API never show. Only a picture link stored with the check is ever fetched.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await params;
  const check = await getCheck(id);
  const index = Number(n);
  const url = check?.status === 'finished' && Number.isInteger(index) ? check.result.findings[index]?.screenshot_url : null;
  if (!url || !url.startsWith('https://') || !new URL(url).hostname.endsWith('.supabase.co')) return new Response('not found', { status: 404 });
  let upstream: Response;
  try {
    upstream = await fetch(url, { redirect: 'error' });
  } catch (err) {
    console.error('[site-check] screenshot fetch failed', id, index, err);
    return new Response('not found', { status: 404 });
  }
  if (!upstream.ok || !upstream.body) return new Response('not found', { status: 404 });
  const contentType = upstream.headers.get('content-type');
  return new Response(upstream.body, {
    headers: {
      'Content-Type': contentType?.startsWith('image/') ? contentType : 'image/jpeg',
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
