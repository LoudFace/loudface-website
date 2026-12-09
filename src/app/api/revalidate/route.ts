import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { pingIndexNow } from '@/lib/indexnow';
import { cmsDocTag, cmsTypeTag } from '@/lib/cms-data';
import { pathsFor } from '@/lib/revalidate-paths';

/**
 * Sanity webhook → on-demand ISR.
 *
 * Without this, content edits in Studio surface only after the 60s ISR window
 * elapses. With this route + a Sanity GROQ-Powered Webhook pointed at
 * https://www.loudface.co/api/revalidate, edits propagate within a few seconds.
 *
 * Sanity sends `sanity-webhook-signature: t=<unix-ms>,v1=<base64url-hmac>`.
 * The HMAC is sha256 of `${timestamp}.${rawBody}` with the shared secret.
 * The body itself is whatever projection you configure in the Studio webhook
 * settings; we expect at least `_type` and `slug` (top-level or nested).
 *
 * To configure in Sanity Studio:
 *   - Add GROQ-Powered Webhook on the project
 *   - URL: https://www.loudface.co/api/revalidate
 *   - Dataset: production
 *   - Trigger: Create, Update, Delete
 *   - Filter: _type in ["blogPost","research","caseStudy","teamMember","testimonial","client","blogFaq","seoPage","industry","serviceCategory","category","technology","recognition","recognitionAi"]
 *   - Projection: { _type, "slug": slug.current, movedFromBlog }
 *   - Secret: same value as SANITY_WEBHOOK_SECRET env var on Vercel
 */

type SanityPayload = {
  _type?: string;
  slug?: string | { current?: string };
  /** A research paper's old blog slug (projection field `movedFromBlog`). */
  movedFromBlog?: string | null;
};

function verifySanitySignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  // Parse "t=<ts>,v1=<sig>"
  const parts = Object.fromEntries(
    header.split(',').map((seg) => seg.trim().split('=') as [string, string])
  );
  const ts = parts.t;
  const sig = parts.v1;
  if (!ts || !sig) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`)
    .digest('base64url');

  if (expected.length !== sig.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

export async function POST(request: Request) {
  const secret = process.env.SANITY_WEBHOOK_SECRET;
  if (!secret) {
    console.error('[sanity-revalidate] SANITY_WEBHOOK_SECRET not configured');
    return NextResponse.json({ error: 'not configured' }, { status: 500 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get('sanity-webhook-signature');

  if (!verifySanitySignature(rawBody, signature, secret)) {
    console.warn('[sanity-revalidate] invalid signature');
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }

  let body: SanityPayload;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const slug = typeof body.slug === 'string' ? body.slug : body.slug?.current;
  const movedFromBlog = typeof body.movedFromBlog === 'string' && body.movedFromBlog ? body.movedFromBlog : undefined;
  const paths = pathsFor(body._type, slug, movedFromBlog);

  for (const p of paths) revalidatePath(p);

  const purgedTags: string[] = [];
  if (body._type) {
    const typeTag = cmsTypeTag(body._type);
    revalidateTag(typeTag, { expire: 0 });
    purgedTags.push(typeTag);

    if (slug) {
      const docTag = cmsDocTag(body._type, slug);
      revalidateTag(docTag, { expire: 0 });
      purgedTags.push(docTag);
    }

    // The blog reads carry the research tag too (they leave out moved posts), so the type tag above already purges
    // them; the old post's own entry is purged by name when the payload carries it.
    if (body._type === 'research' && movedFromBlog) {
      const oldPostTag = cmsDocTag('blogPost', movedFromBlog);
      revalidateTag(oldPostTag, { expire: 0 });
      purgedTags.push(oldPostTag);
    }
  }

  // Push the changed paths to IndexNow so Bing/Yandex/ChatGPT-search re-crawl
  // within minutes. Excludes LLM index files (not in any sitemap) and bulk
  // per-document `recognition` sync writes (the single `recognitionAi` doc
  // written at the end of each sync pings IndexNow for /recognition once).
  const indexable = body._type === 'recognition'
    ? []
    : paths.filter((p) => !p.startsWith('/llms') && !p.startsWith('/sitemap'));
  const indexNowStatus = indexable.length ? await pingIndexNow(indexable) : null;

  return NextResponse.json({
    revalidated: true,
    type: body._type ?? null,
    slug: slug ?? null,
    paths,
    purgedTags,
    indexNowStatus,
  });
}
