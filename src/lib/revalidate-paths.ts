/**
 * Which page paths a Sanity document type touches.
 *
 * Shared by the Sanity webhook (`src/app/api/revalidate/route.ts`, on every
 * content change) and the inline editor's Sanity publish path
 * (`src/lib/inline-edit/sanity-store.ts`, right after a patch), so both agree
 * on what a `blogPost`, `caseStudy`, etc. actually renders onto.
 */
/**
 * The document types the inline editor may patch.
 *
 * A subset of `pathsFor` below: synced read-only types (`recognition`,
 * `recognitionAi`) have revalidation routes in `pathsFor` but are intentionally
 * excluded here so inline editors never overwrite sync-owned documents.
 * `inline-edit-sanity.test.ts` fails if any editable type lacks its own route.
 */
export const EDITABLE_TYPES = new Set([
  'blogPost',
  'research',
  'caseStudy',
  'teamMember',
  'testimonial',
  'client',
  'blogFaq',
  'seoPage',
  'industry',
  'serviceCategory',
  'category',
  'technology',
]);

/**
 * `movedFromBlog` is a research paper's old blog slug, when the caller has it (the webhook projection can send it).
 * A paper changes what the blog lists (BLOG_NOT_MOVED_TO_RESEARCH in src/lib/blog-exclusion.ts), so a research change
 * also refreshes /blog and the old post's path.
 */
export function pathsFor(type: string | undefined, slug: string | undefined, movedFromBlog?: string): string[] {
  // Always invalidate the LLM indexes — they aggregate all content.
  // /sitemap.xml is a no-store route handler; purging it is a no-op kept so the path list stays complete.
  const always = ['/llms.txt', '/llms-full.txt', '/sitemap.xml'];

  switch (type) {
    case 'blogPost':
      return [...always, '/', '/blog', slug ? `/blog/${slug}` : null].filter(Boolean) as string[];
    case 'research':
      return [
        ...always,
        '/',
        '/research',
        slug ? `/research/${slug}` : null,
        '/blog',
        movedFromBlog ? `/blog/${movedFromBlog}` : null,
      ].filter(Boolean) as string[];
    case 'caseStudy':
      return [...always, '/', '/case-studies', slug ? `/case-studies/${slug}` : null].filter(Boolean) as string[];
    case 'teamMember':
      return [...always, '/about', slug ? `/team/${slug}` : null].filter(Boolean) as string[];
    case 'testimonial':
    case 'client':
    case 'blogFaq':
      return [...always, '/', '/about'];
    case 'seoPage':
    case 'industry':
      return [...always, '/', '/seo-for', slug ? `/seo-for/${slug}` : null].filter(Boolean) as string[];
    case 'serviceCategory':
      return [...always, '/', slug ? `/services/${slug}` : null].filter(Boolean) as string[];
    case 'category':
    case 'technology':
      return [...always, '/', '/blog', '/case-studies'];
    case 'recognition':
    case 'recognitionAi':
      return [...always, '/recognition'];
    default:
      // Unknown type: fall back to a homepage purge — cheap, safe.
      return [...always, '/'];
  }
}
