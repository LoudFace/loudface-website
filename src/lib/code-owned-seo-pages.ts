import { SITE_ORIGIN } from './agent-policy';
import type { SeoPage } from './types';

export interface CodeOwnedSeoPage extends SeoPage {
  'meta-description': string;
  'hero-headline': string;
  /** ISO date the code-owned industry page was last updated, for sitemap <lastmod>. */
  lastModified: string;
}

/**
 * Industry pillar pages owned in code (JSON under src/data/content/seo-for-*.json)
 * rather than Sanity `seoPage` documents. Shared by /seo-for hub JSON-LD,
 * /sitemap.xml, /llms.txt, /llms-full.txt, /mcp, and /a2a so none drift apart.
 */
export const CODE_OWNED_SEO_PAGES: readonly CodeOwnedSeoPage[] = [
  {
    id: 'code-hr-tech',
    name: 'HR Tech SaaS',
    slug: 'hr-tech',
    'meta-description':
      'SEO, AEO and GEO for HR tech SaaS. Build a buyer-led discovery system for HRIS, ATS and payroll categories.',
    'hero-headline': 'SEO, AEO and GEO for HR Tech SaaS',
    lastModified: '2026-09-05',
  },
  {
    id: 'code-edtech',
    name: 'EdTech SaaS',
    slug: 'edtech',
    'meta-description':
      'SEO, AEO and GEO for edtech SaaS. Build the evidence, privacy, rostering and procurement pages institutional buyers check before they buy.',
    'hero-headline': 'SEO, AEO and GEO for EdTech SaaS',
    lastModified: '2026-09-06',
  },
  {
    id: 'code-ai-startups',
    name: 'AI Startups',
    slug: 'ai-startups',
    'meta-description':
      'SEO, AEO and GEO for AI startups. Build the data-handling, governance, accuracy and documentation pages a security reviewer checks before they buy.',
    'hero-headline': 'SEO, AEO and GEO for AI Startups',
    lastModified: '2026-09-10',
  },
];

export const CODE_OWNED_SEO_SLUGS = new Set(CODE_OWNED_SEO_PAGES.map((page) => page.slug));

export interface CmsLlmsSeoPage {
  slug: string;
  name: string;
  heroDescription?: string;
}

export interface LlmsSeoPageEntry {
  title: string;
  url: string;
  description: string;
}

/**
 * Merge Sanity `seoPage` records with the code-owned industry pillar pages,
 * deduplicating by slug so code-owned definitions remain canonical.
 */
export function mergeSeoPagesForLlms(
  cmsPages: readonly CmsLlmsSeoPage[],
  formatDescription: (text: string) => string = (text) => text,
): LlmsSeoPageEntry[] {
  const fromCms = cmsPages
    .filter((sp) => !CODE_OWNED_SEO_SLUGS.has(sp.slug))
    .map((sp) => ({
      title: sp.name,
      url: `${SITE_ORIGIN}/seo-for/${sp.slug}`,
      description: formatDescription(sp.heroDescription ?? '') || sp.name,
    }));

  const fromCode = CODE_OWNED_SEO_PAGES.map((sp) => ({
    title: sp['hero-headline'],
    url: `${SITE_ORIGIN}/seo-for/${sp.slug}`,
    description: formatDescription(sp['meta-description']),
  }));

  return [...fromCms, ...fromCode];
}
