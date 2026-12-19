import { draftMode } from 'next/headers';
import { fetchItemBySlug } from '@/lib/cms-data';
import type { ResearchStudy } from '@/lib/types';
import { logoHref } from '../../research-v11/charts/logo';
import { shareCard } from '../../research-v11/charts/share';
import { paperUrl } from '../../research-v11/view';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const slug = params.get('slug');
  const key = params.get('key');
  if (!slug || !/^[a-z0-9-]{1,200}$/.test(slug) || !key || !/^[\w-]{1,128}$/.test(key)) {
    return new Response(null, { status: 400 });
  }
  // The shared CMS reader switches to unpublished documents in draft mode.
  if ((await draftMode()).isEnabled) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const study = await fetchItemBySlug<ResearchStudy>('research', slug);
  const figure = study?.figures?.find(item => item.key === key);
  if (!figure) return new Response(null, { status: 404 });

  const { svg } = shareCard(figure, paperUrl(slug), logoHref);
  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
