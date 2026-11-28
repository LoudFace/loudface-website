import type { NextConfig } from "next";

/** The 12 studies that moved from /blog/<slug> to /research/<slug> on 3 Nov 2026 (see redirects() below). */
const STUDIES_MOVED_TO_RESEARCH = [
  'do-ai-engines-recommend-the-same-agencies',
  'how-long-does-seo-take',
  'state-of-b2b-saas-seo',
  'state-of-b2b-saas-content-marketing',
  'state-of-b2b-saas-marketing-ai-search',
  'ai-share-of-voice-formula',
  'hr-tech-ai-visibility-index-2026',
  'devtools-ai-visibility-index-2026',
  'cybersecurity-saas-ai-visibility-index-2026',
  'which-ai-engine-cites-fintech-brands',
  'ai-answer-gap-b2b-saas-2026',
  'ai-citation-benchmark-b2b-saas-2026',
];

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: [
      'embla-carousel',
      'embla-carousel-react',
      'embla-carousel-autoplay',
      'embla-carousel-wheel-gestures',
      'posthog-js',
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
      },
    ],
    // ─── Sanity CDN bandwidth: cache hard at the Vercel edge ─────────
    // Every Sanity image is routed through next/image (see the *-v3
    // components). Vercel fetches each source ONCE and serves the
    // optimized copy from its own cache; visitors never touch
    // cdn.sanity.io. This is what keeps us off Sanity's bandwidth meter
    // (101.6 GB / 100 GB blew the free plan in July 2026 and hard-402'd
    // the whole project — GROQ *and* images — until the cycle reset).
    //
    // Next 16 raised the minimumCacheTTL default 60s → 14400 (4h), but 4h
    // still means Vercel re-pulls every image from Sanity 6x/day, which
    // alone would NOT fix the bill. 2678400 = 31 days.
    //
    // Expiry = MAX(minimumCacheTTL, upstream Cache-Control), so this is a
    // floor, not a cap.
    //
    // Safe because Sanity asset URLs are CONTENT-ADDRESSED — the filename
    // embeds the asset hash (…-3024x1890.jpg), so re-uploading an image
    // yields a NEW url and thus a new cache entry. There is no staleness
    // risk and nothing to invalidate. (The docs' "keep the TTL low"
    // caveat is aimed at mutable upstreams; ours are immutable.)
    minimumCacheTTL: 2678400,
    // Next 16 made `qualities` a strict ALLOWLIST that defaults to [75];
    // the optimizer hard-400s ("q parameter (quality) of 82 is not
    // allowed") on any value not listed. 82 is what our <Image>s request:
    // the Sanity sources are already encoded at q=82, and re-encoding
    // those to the default q=75 measurably compounds generation loss on
    // text-heavy client screenshots (RMSE vs master: 1.73 today → 2.63 at
    // q=75 → 2.06 at q=82) while saving only ~7 KB/image. 75 stays listed
    // so any un-annotated <Image> still renders instead of 400ing.
    qualities: [75, 82],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // Every page URL answers in HTML or Markdown depending on the
          // Accept header (see src/proxy.ts). Without Vary: Accept a CDN can
          // hand whichever variant it cached first to everyone — an agent
          // gets HTML, or a browser gets Markdown. Set here rather than in
          // the proxy: Next.js overwrites the proxy's Vary on HTML responses.
          { key: 'Vary', value: 'Accept' },
        ],
      },
      // ─── Agent-useful Link headers (Peec Agent readiness, 2026-10-27) ─────────
      // Every public page points at its Markdown twin (src/proxy.ts serves <path>.md and /index.md for
      // the homepage) and at llms.txt. Set here rather than in src/proxy.ts: Next replaces a Link header
      // the proxy sets with its own font preloads, and a header from this file is sent as a separate
      // Link line next to them. One Link per rule: Next keeps only the last of two headers with the same key. The excluded prefixes have no Markdown twin worth a pointer.
      {
        source: '/',
        headers: [
          {
            key: 'Link',
            value:
              '<https://www.loudface.co/index.md>; rel="alternate"; type="text/markdown", <https://www.loudface.co/llms.txt>; rel="describedby"; type="text/plain"',
          },
        ],
      },
      {
        source:
          '/:path((?!(?:api|_next|studio|p|a|fb|feedback|dev-preview|edit|thank-you|apply|preview|figures|mcp|a2a)(?:/|$))[^.]+)',
        headers: [
          {
            key: 'Link',
            value:
              '<https://www.loudface.co/:path.md>; rel="alternate"; type="text/markdown", <https://www.loudface.co/llms.txt>; rel="describedby"; type="text/plain"',
          },
        ],
      },
      // Self-running figures in public/figures/ are embedded by our own pages in an iframe (the homepage's
      // launch stack, 2026-10-12). SAMEORIGIN lets the site frame them (every other path keeps DENY);
      // noindex keeps the bare figure page out of search; indexifembedded lets Google credit its words to the page
      // that frames it (the homepage's What we do callouts).
      // The later rule wins for the same key.
      {
        source: '/figures/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Robots-Tag', value: 'noindex, indexifembedded' },
        ],
      },
      // ─── X-Robots-Tag: noindex on non-page assets ────────────────────
      // Googlebot MUST be able to fetch /_next/static/* to render our
      // pages (JS chunks, CSS, etc.). But every Vercel deploy generates
      // new chunk hashes, and Google was bucketing each one as a
      // separate "Crawled - currently not indexed" entry — 742 of them
      // accumulated between Feb and May 2026, drowning the GSC coverage
      // report. The fix is `X-Robots-Tag: noindex`: Google keeps fetching
      // for rendering, but stops treating these URLs as indexable pages.
      // Standard Next.js best practice; doesn't change SEO at all,
      // cleans up the dashboard.
      //
      // Same pattern applied to: fonts, favicon, manifest, OG image
      // generators — all are crawled-as-part-of-rendering but aren't
      // pages.
      {
        source: '/_next/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        source: '/fonts/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          { key: 'X-Robots-Tag', value: 'noindex, indexifembedded' },
        ],
      },
      {
        source: '/favicon.ico',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        source: '/site.webmanifest',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        source: '/opengraph-image',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      // Partners is the only remaining per-page OG generator (blog / case-study
      // / team per-slug routes were removed — their parent generateMetadata
      // always sets openGraph.images, so the file-based routes were dead).
      {
        source: '/partners/opengraph-image-:hash',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      // ─── Client design previews: /preview/* is NEVER indexable ───────
      // Staged design links we share with a client before the design is
      // public. Drop a self-contained .html into public/preview/ (see the
      // README there) and share loudface.co/preview/<slug>. This header is
      // the SOLE mechanism that keeps these URLs out of Google — and it only
      // works because Googlebot is deliberately NOT disallowed from /preview/
      // in robots.txt (a disallow would block the crawl, so this header would
      // never be seen and the bare URL could still be indexed — see the long
      // note in src/app/robots.ts). Do not remove this, and do not "also"
      // add a Googlebot disallow thinking it's safer — it's the opposite.
      // NOTE: noindex ≠ private — anyone with the link can open it (/preview/*
      // is public by default). Vercel's built-in Deployment Protection can't
      // gate one path (it's domain-level — would lock all of loudface.co), but
      // /preview/* CAN be gated with an auth check in src/proxy.ts (Basic
      // Auth / token — not wired yet). Details: public/preview/README.md.
      {
        source: '/preview/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      // ─── Client proposals: /p/* is NEVER indexable ───────────────────
      // Gated proposals served at loudface.co/p/<token> (see
      // src/app/(proposal)/p/[token]/page.tsx and docs/PROPOSALS.md). The
      // access code keeps a stranger from READING one; this header keeps the
      // URL out of search results if a client ever pastes the link somewhere
      // public.
      //
      // Same trap as /preview/ above: do NOT "also" add a /p/ disallow to
      // robots.txt. A disallowed crawler never fetches the page, so it never
      // reads this header, and the bare URL can still be indexed. The page
      // must stay crawlable for the noindex to do its job — the crawler that
      // fetches it hits the access gate and finds nothing to index.
      {
        source: '/p/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }],
      },
      // Gated prospect audits (/a/<token>) carry the same noindex protection as /p/<token>.
      {
        source: '/a/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }],
      },
      // ─── Long-lived cache for static assets served from public/ ──────
      // (next/font assets in _next/static/ already get immutable from Vercel)
      {
        source: '/images/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, stale-while-revalidate=86400' },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      // Clean client-preview URLs: loudface.co/preview/<slug> serves the
      // self-contained file at public/preview/<slug>.html — no ".html" in
      // the link we hand a client. This is an `afterFiles` rewrite (plain
      // array), so a direct hit on /preview/<slug>.html still serves the
      // file first and this only fires for the extension-less URL.
      {
        source: '/preview/:slug',
        destination: '/preview/:slug.html',
      },
    ];
  },
  async redirects() {
    return [
      // The production alias loudface-website.vercel.app served the whole site
      // as a second indexable copy: in the 28 days to 2026-10-08 AI engines
      // retrieved 79 of its URLs 925 times and cited them 190 times (Peec), and
      // none of it counted for loudface.co. Send that one host to www, same
      // path and query. Next anchors the value and the dots are escaped, so
      // preview hosts (loudface-website-git-*, hashed deployment URLs) never
      // match, and neither does the weekly cron, which Vercel calls on the
      // hashed deployment URL. First in the list, so a vercel.app URL reaches
      // its www twin in one hop. Pinned by src/lib/__tests__/host-redirect.test.ts.
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'loudface-website\\.vercel\\.app' }],
        destination: 'https://www.loudface.co/:path*',
        permanent: true,
      },
      // ─── Studies moved from /blog to /research (3 Nov 2026) ─────────────────
      // The 12 original-research posts became papers on /research/<same slug> (docs/research-section.md). Their
      // blogPost documents stay in Sanity; each research document names its old slug in `movedFromBlog`, which drops
      // the post from every blog list (src/lib/blog-exclusion.ts). The .md twin moves with the page: redirects run
      // before src/proxy.ts, so /blog/<slug>.md would otherwise still be answered from the old post.
      // Pinned by src/lib/__tests__/research-redirects.test.ts.
      ...STUDIES_MOVED_TO_RESEARCH.flatMap((slug) => [
        { source: `/blog/${slug}`, destination: `/research/${slug}`, permanent: true },
        { source: `/blog/${slug}.md`, destination: `/research/${slug}.md`, permanent: true },
      ]),
      // Team page hidden via TEAM_HIDDEN (src/app/about-v3/data.ts). 301 rather
      // than 404 so any inbound link or existing index entry lands somewhere real.
      { source: '/team/chandana-pitta', destination: '/about', permanent: true },
      // Rezwan and David have left the team (Arnel, 2026-09-27); their profiles point to Arnel's.
      { source: '/team/rezwan-nahid', destination: '/team/arnel-bukva', permanent: true },
      { source: '/team/david-dobrijevic', destination: '/team/arnel-bukva', permanent: true },
      // Crawlers probe the WordPress/Yoast sitemap convention even though we
      // never published it — ~10 404s/day (Cloudflare analytics, 2026-07-28),
      // Meta's and other AI crawlers among them. Point it at the real sitemap
      // rather than spending those hits on a 404.
      {
        source: '/sitemap_index.xml',
        destination: '/sitemap.xml',
        permanent: true,
      },
      // Old Webflow → New Next.js URL mapping
      // Case studies (base + wildcard for any deep links)
      {
        source: '/work',
        destination: '/case-studies',
        permanent: true,
      },
      {
        source: '/work/:slug*',
        destination: '/case-studies/:slug*',
        permanent: true,
      },
      // Unpublished Finnrick case studies: were 410 Gone in middleware, but both
      // URLs had been indexed — indexed URLs 301 to the nearest live alternative
      // instead of 410 (see /blog/stop-410-url-decay-decision-tree). 2026-07-19.
      {
        source: '/case-studies/finnrick-analytics',
        destination: '/case-studies',
        permanent: true,
      },
      {
        source: '/case-studies/finnrick-peptide-testing',
        destination: '/case-studies',
        permanent: true,
      },
      // The Pond case study shipped as pond-ai-search-speed on 2026-10-18 and moved the
      // same day to pond-ai, so the URL outlives the early "speed" angle (Arnel).
      {
        source: '/case-studies/pond-ai-search-speed',
        destination: '/case-studies/pond-ai',
        permanent: true,
      },
      // Singular → plural case-study URLs.
      // Discovered 2026-05-27 in Cloudflare AI Crawl Control logs: TikTokSpider
      // and other AI bots were fetching /case-study/<slug> (singular) and
      // getting 404s. Likely from older external references or a model that
      // pattern-matched a near-by URL shape. Catch them with a 301 so the
      // canonical /case-studies/<slug> page wins the link equity.
      {
        source: '/case-study',
        destination: '/case-studies',
        permanent: true,
      },
      {
        source: '/case-study/:slug*',
        destination: '/case-studies/:slug*',
        permanent: true,
      },
      // Policy pages (old Webflow nested structure → flat)
      {
        source: '/policy-pages/terms-of-service',
        destination: '/terms',
        permanent: true,
      },
      {
        source: '/policy-pages/privacy-policy',
        destination: '/privacy',
        permanent: true,
      },
      {
        source: '/policy-pages/cookie-policy',
        destination: '/cookies',
        permanent: true,
      },
      {
        source: '/policy-pages/:slug*',
        destination: '/privacy',
        permanent: true,
      },
      // Renamed/removed pages
      // Andrej Vidovic left the team (2026-07-05); his /team page was indexed,
      // so 301 the old URL to /about rather than let it 404.
      {
        source: '/team/andrej-vidovic',
        destination: '/about',
        permanent: true,
      },
      {
        source: '/about-us',
        destination: '/about',
        permanent: true,
      },
      // NOTE: the permanent 301 /contact → / was REMOVED (2026-07-15) so the
      // net-new v3 /contact page can resolve. Do NOT re-add it. Browsers that
      // cached the old 301 will keep redirecting until their cache expires;
      // nothing to do server-side.
      // NOTE: the permanent 301 /services → /services/webflow was REMOVED
      // (2026-07-12) so the net-new /services hub page can resolve. Do NOT
      // re-add it. Browsers that cached the old 301 will keep redirecting until
      // their cache expires; nothing to do server-side (a permanent redirect
      // can't be un-cached remotely — only time/hard-reload clears it).
      {
        source: '/why-webflow',
        destination: '/services/webflow',
        permanent: true,
      },
      // The /careers → /about redirect was REMOVED (2026-08-27) so the net-new
      // /careers page can resolve — same playbook as /contact (2026-07-15) and
      // /services (2026-07-12). Do NOT re-add it. Because it was a PERMANENT
      // redirect, browsers and crawlers that already cached it will keep
      // sending /careers to /about until that cache expires; there is nothing
      // to do server-side (a permanent redirect cannot be un-cached remotely —
      // only time or a hard reload clears it). Request reindexing of /careers
      // in Search Console to shorten that for Google.
      // Old Webflow service pages with random suffixes → current service pages
      {
        source: '/services/webflow-development-pnkr2',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/services/design-pia5o',
        destination: '/services/ux-ui-design',
        permanent: true,
      },
      {
        source: '/services/copywriting-5n9z9',
        destination: '/services/copywriting',
        permanent: true,
      },
      {
        source: '/services/cms-migration-x841v',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/services/branding-jvbsh',
        destination: '/services/ux-ui-design',
        permanent: true,
      },
      {
        source: '/services/seo-62e9c',
        destination: '/services/seo-aeo',
        permanent: true,
      },
      // ─── GEO service page → exact-match head-term slug (2026-07-13) ──────
      // /services/geo was renamed /services/geo-agency. Its copy was
      // dual-verified through the content-engine loop and targets the
      // "generative engine optimization agency" head term; the exact-match
      // slug is the on-page move the 2026-07-12 recon called for. 301 the old
      // path so its equity and any lingering inbound nav ride to the new URL.
      {
        source: '/services/geo',
        destination: '/services/geo-agency',
        permanent: true,
      },
      // AI-bot 404 hygiene (surfaced via Cloudflare AI Crawl Control 2026-05-24).
      // Bots and models occasionally pattern-match `/post/<slug>` (a Webflow-era
      // URL prefix) instead of our current `/blog/<slug>`. Catch-all 301.
      {
        source: '/post/:slug*',
        destination: '/blog/:slug*',
        permanent: true,
      },
      // AI Crawler extrapolated a 2026-year-stamped CMS-for-marketers URL that
      // doesn't exist. Closest topical match is the existing piece (which is
      // already 2026-relevant in content + title).
      {
        source: '/blog/cms-for-marketers-2026',
        destination: '/blog/webflow-best-cms-for-marketers',
        permanent: true,
      },
      // "The AI Demand Engine" post unpublished 2026-09-23 (it walked through an
      // internal system). The server-logs playbook states the same thesis.
      {
        source: '/blog/track-ai-bot-404s-cloudflare-notion',
        destination: '/blog/server-logs-ai-bot-traffic-playbook',
        permanent: true,
      },
      // Broken blog slugs → closest matching live posts
      {
        source: '/blog/webflow-vs-framer',
        destination: '/blog/webflow-vendors-compared',
        permanent: true,
      },
      {
        source: '/blog/the-future-of-webflow',
        destination: '/blog/answer-engine-optimization-guide-2026',
        permanent: true,
      },
      {
        source: '/blog/is-webflow-good-for-small-businesses',
        destination: '/blog/why-saas-companies-are-moving-to-webflow-in-2026-and-what-they-gain',
        permanent: true,
      },
      {
        source: '/blog/seo-vs-aeo-what-actually-changes-for-your-webflow-site-in-2026',
        destination: '/blog/seo-vs-aeo-for-webflow',
        permanent: true,
      },
      {
        source: '/blog/seo-vs-aeo-webflow',
        destination: '/blog/seo-vs-aeo-for-webflow',
        permanent: true,
      },
      // AEO topical-authority cleanup — redirect cannibalizing thin posts
      // into the canonical AEO guide so Google can attribute one URL.
      {
        source: '/blog/aeo-strategies-that-work',
        destination: '/blog/answer-engine-optimization-guide-2026',
        permanent: true,
      },
      {
        source: '/blog/aeo-for-webflow-how-to-make-your-site-discoverable-by-ai-search-engines',
        destination: '/blog/answer-engine-optimization-guide-2026',
        permanent: true,
      },
      // Webflow-agency decision cluster — four overlapping posts splitting
      // authority. Consolidate into /blog/best-webflow-agencies as the general
      // canonical (the /blog/best-b2b-saas-webflow-agencies-2026 sibling
      // remains its own thing for that specific intent).
      {
        source: '/blog/top-webflow-agency',
        destination: '/blog/best-webflow-agencies',
        permanent: true,
      },
      {
        source: '/blog/how-to-choose-the-right-webflow-agency-for-your-brand',
        destination: '/blog/best-webflow-agencies',
        permanent: true,
      },
      {
        source: '/blog/why-choose-loudface-webflow-agency',
        destination: '/about',
        permanent: true,
      },
      // Webflow pricing cluster — duplicate intent. The agency-pricing post is
      // the canonical (with the B2B SaaS variant as its sibling); the older
      // "understanding-webflow-pricing" piece merges into it.
      {
        source: '/blog/understanding-webflow-pricing',
        destination: '/blog/webflow-agency-pricing',
        permanent: true,
      },
      // Cluster D agency-philosophy overlap — these long-URL pieces from the
      // 2026-01 batch cover the same intent as their newer canonical siblings.
      // The dev-costs piece duplicates /blog/webflow-agency-cost-b2b-saas-2026
      // intent; the future-of-AI piece duplicates /blog/webflow-ai-revolution.
      {
        source: '/blog/how-ai-webflow-systems-reduce-development-costs-for-scaling-teams',
        destination: '/blog/webflow-agency-cost-b2b-saas-2026',
        permanent: true,
      },
      {
        source: '/blog/the-future-of-webflow-ai-assisted-design-development-and-optimization',
        destination: '/blog/webflow-ai-revolution',
        permanent: true,
      },
      // Webflow-for-ecommerce duplicate — /blog/is-webflow-good-for-ecommerce-...
      // covered the same intent as /blog/webflow-for-ecommerce but with a
      // much longer URL. Merge the long-URL version into the canonical.
      {
        source: '/blog/is-webflow-good-for-ecommerce-the-honest-2026-review-features-costs-alternatives',
        destination: '/services/webflow',
        permanent: true,
      },
      // Webflow brand overhaul news piece (2024-10) — topical, thin (3K chars),
      // covered by the broader /blog/webflow-ai-revolution canonical now.
      {
        source: '/blog/webflows-new-brand-overhaul-and-platform-updates',
        destination: '/blog/webflow-ai-revolution',
        permanent: true,
      },
      // "Stop Optimizing for Google" / AI-first content architecture — broad
      // AEO framing duplicates the canonical AEO guide. The sub-topical pieces
      // (40-60 word rule, share-of-answer, citation authority) already cover
      // the specifics. Merge into the canonical.
      {
        source: '/blog/ai-first-content-architecture',
        destination: '/blog/answer-engine-optimization-guide-2026',
        permanent: true,
      },
      // Broken case study slugs → correct case study pages
      {
        source: '/case-studies/toku-icypeas',
        destination: '/case-studies/toku-design-messaging-upgrade',
        permanent: true,
      },
      {
        source: '/case-studies/icypeas',
        destination: '/case-studies/b2b-saas-brand-and-website-redesign-case-study',
        permanent: true,
      },
      {
        source: '/case-studies/toku',
        destination: '/case-studies/toku-design-messaging-upgrade',
        permanent: true,
      },
      // Draft case study linked from blog content
      {
        source: '/case-studies/ciela',
        destination: '/case-studies',
        permanent: false,
      },
      // ─── GSC drilldown cleanup (2026-05-17) ──────────────────────────
      // 4 thin Webflow-era posts that Google has been flagging as
      // "Crawled — currently not indexed" for 1-4 months. Last crawls
      // ranged Jan 28 to Apr 11. Each merges into the closest canonical
      // sibling so Google can consolidate authority and stop bucketing
      // them as low-quality.
      {
        // "The Problem With Traditional Webflow Agencies" — opinion
        // piece, low traffic. Merges into the canonical agency listicle.
        source: '/blog/the-problem-with-traditional-webflow-agencies',
        destination: '/blog/best-webflow-agencies',
        permanent: true,
      },
      {
        // "Why Are Startups Switching to Webflow" — generic, 0 impressions.
        // The 2026 SaaS-moving-to-Webflow piece covers the same intent
        // with current evidence.
        source: '/blog/why-are-startups-switching-to-webflow',
        destination: '/blog/why-saas-companies-are-moving-to-webflow-in-2026-and-what-they-gain',
        permanent: true,
      },
      {
        // "How to Future-Proof Your Webflow Website for Search and AI
        // Agents" — duplicates the canonical AEO guide.
        source: '/blog/how-to-future-proof-your-webflow-website-for-search-and-ai-agents',
        destination: '/blog/answer-engine-optimization-guide-2026',
        permanent: true,
      },
      {
        // "Webflow Zapier Integration" — thin integration post.
        // The broader tools+integrations listicle covers this.
        source: '/blog/webflow-zapier-integration',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        // "Webflow Website Design" — generic, last crawled Jan 28.
        // Funnel to the service page rather than redirecting between
        // blog posts.
        source: '/blog/webflow-website-design',
        destination: '/services/webflow',
        permanent: true,
      },
      // ─── AI-crawl 404 hygiene (Peec agent analytics 2026-05-25) ──────────
      // Surfaced via Cloudflare AI agent traffic logs (May 13–25).
      // AI models are pattern-matching these slugs from training data or
      // hallucinating plausible URL structures. All returning 404 to real
      // AI-driven users. 7+ lost visits in 12 days for TradeMomentum alone.
      //
      // TradeMomentum — 7 distinct wrong-slug guesses across 6 bots.
      {
        source: '/case-studies/trademomentum',
        destination: '/case-studies/trademomentum-niche-aeo-organic-growth',
        permanent: true,
      },
      {
        source: '/case-studies/trade-momentum',
        destination: '/case-studies/trademomentum-niche-aeo-organic-growth',
        permanent: true,
      },
      {
        source: '/case-studies/tradeMomentum',
        destination: '/case-studies/trademomentum-niche-aeo-organic-growth',
        permanent: true,
      },
      {
        source: '/case-studies/trademomentum-aeo',
        destination: '/case-studies/trademomentum-niche-aeo-organic-growth',
        permanent: true,
      },
      {
        source: '/case-studies/trademomentum-ai-bootcamp-aeo',
        destination: '/case-studies/trademomentum-niche-aeo-organic-growth',
        permanent: true,
      },
      {
        source: '/case-studies/how-trademomentum-became-the-ais-pick-for-60-day-trading-bootcamps',
        destination: '/case-studies/trademomentum-niche-aeo-organic-growth',
        permanent: true,
      },
      {
        source: '/case-studies/how-trademomentum-became-the-ai-pick-for-60-day-trading-bootcamps',
        destination: '/case-studies/trademomentum-niche-aeo-organic-growth',
        permanent: true,
      },
      // Outbound Specialist — AI guessing longer descriptive slug
      {
        source: '/case-studies/outbound-specialist-high-converting-landing-page',
        destination: '/case-studies/outbound-specialist',
        permanent: true,
      },
      // Arnel team page — AI routing to /about/ prefix instead of /team/
      {
        source: '/about/arnel-bukva',
        destination: '/team/arnel-bukva',
        permanent: true,
      },
      // AEO pricing post — AI citing a slightly different slug variant
      {
        source: '/blog/aeo-agency-pricing-for-b2b-saas-2026',
        destination: '/blog/aeo-agency-pricing-b2b-saas-2026',
        permanent: true,
      },
      // ─── B2B SaaS agency listicles: partial fold 3→2 (2026-06-06) ──────
      // After the 2026-05-29 full revert, a cross-channel validation (GSC +
      // Peec per-prompt + live AI transcripts) split the three near-synonym
      // listicles into two distinct calls rather than one:
      //   • KEEP best-organic-growth-agencies-b2b-saas-2026 — it is the
      //     STRONGEST of the three on BOTH channels (GSC ~1,161 imp/7d at avg
      //     pos 7.1; ~128 Peec mentions) and owns "organic growth agency"
      //     prompts the SEO canonical wins 0 citations on (e.g. pr_7c52b3cc:
      //     62 vs 0, pr_539afd7b: 35 vs 0). Folding it would 301 a page-1 URL
      //     into a page-4 one — real fan-out, not fragmentation.
      //   • FOLD best-b2b-saas-content-seo-agencies-2026 — weakest on both
      //     channels (GSC ~57 imp/7d; ~38 Peec mentions); its AI citations
      //     overlap the canonical, which already co-cites on its one owned
      //     prompt. Consolidating weak→strong concentrates without real loss.
      // best-aeo-agencies-b2b-saas-2026 stays separate (distinct AEO cluster).
      {
        source: '/blog/best-b2b-saas-content-seo-agencies-2026',
        destination: '/blog/best-b2b-saas-seo-agencies',
        permanent: true,
      },
      // ─── year-free rename of the AEO flagship (2026-09-02) ────────────────
      // best-aeo-agencies-2026 -> best-aeo-agencies. NOT a fold: same page,
      // same content, rebuilt and moved to a year-free slug so it stops needing
      // an annual rename (Abhay). Evidence for dropping the year: 0 of 14
      // competitor URLs sampled in the SERP + AI-citation recon carry a year in
      // the URL, while ~90% carry it in the title; ours was the only
      // year-stamped slug in the sample. Ranking risk is low and the 301 is
      // mandatory: the page held ~position 9.6 across 180 days (7 clicks, 4,202
      // impressions) and had fallen to zero impressions in the trailing 28 days,
      // so there is little live ranking to lose but real history and AI-side URL
      // equity to carry. It is also the single most-cited URL in our category on
      // ChatGPT (8 citations in the recon sample), which is exactly the equity a
      // 301 preserves and a 410 would throw away.
      {
        source: '/blog/best-aeo-agencies-2026',
        destination: '/blog/best-aeo-agencies',
        permanent: true,
      },
      // ─── AEO cluster: fold the redundant LLM-SEO near-synonym (2026-06-23) ──
      // best-llm-seo-aeo-agencies-b2b-saas-2026 has ZERO unique Peec prompt
      // wins (~12 cites, every prompt dominated by best-aeo-agencies-b2b-saas-
      // 2026: 66 vs 3, 23 vs 3, 22 vs 4). The canonical already covers the
      // "LLM SEO / LLMO" synonym (its "AEO vs GEO vs LLMO" section), so no
      // content is lost. Pure fragmentation → fold weak into strong; 301 (not
      // 410) preserves URL equity. The other two AEO listicles stay separate —
      // each owns distinct prompts the others win 0 on (verified per-prompt).
      {
        source: '/blog/best-llm-seo-aeo-agencies-b2b-saas-2026',
        destination: '/blog/best-aeo-agencies-b2b-saas-2026',
        permanent: true,
      },
      // ─── boutique retirement (2026-08-05 listicle consolidation, Tier 1) ──
      // boutique-seo-agency-for-b2b-saas-2026: 0 Peec citations/30d, 0 GSC
      // clicks/28d, and the worst "boutique" self-label offender (voices/
      // loudface.md) — the exact framing AI engines lift as the low-sentiment
      // "boutique / less-enterprise" verdict. A generic AI-native-agency
      // explainer whose topics the SEO canonical already covers; nothing
      // unique to fold. 301 (not 410) preserves URL equity.
      {
        source: '/blog/boutique-seo-agency-for-b2b-saas-2026',
        destination: '/blog/best-b2b-saas-seo-agencies',
        permanent: true,
      },
      // ─── GEO cluster: fold the 07-08 head-term duplicate (2026-07-10) ──
      // best-generative-engine-optimization-agencies-2026 (shipped 07-08 by
      // the daily loop) duplicated the "Best GEO Agencies 2026" head term the
      // established page already owns. Evidence at fold time:
      //   • KEEP best-geo-agencies-b2b-saas-2026 — 77 Peec citations/30d
      //     (cite-rate 1.4), 2,044 GSC imp/14d incl. pos 1.0 queries, 12.7k
      //     words. The equity page.
      //   • FOLD best-generative-engine-optimization-agencies-2026 — 2 days
      //     live, 2 citations, zero GSC history. Its unique scored-rubric
      //     elements were grafted into the survivor before this 301.
      // Root cause tracked as the P1 cannibalization flag (Pending
      // Commitments, 2026-07-09); collision-gate fix is a separate P2.
      {
        source: '/blog/best-generative-engine-optimization-agencies-2026',
        destination: '/blog/best-geo-agencies-b2b-saas-2026',
        permanent: true,
      },
      // ─── Webflow-era kill list (2026-05-26 structural audit) ─────────
      // Two old Webflow posts from the structural audit. Both fail the
      // KEEP threshold (<100 imps/mo for vs-alternatives, ~108 imps but
      // tiny addressable volume for preview-cms). Consolidate into the
      // canonical destinations that already cover the same intent.
      {
        source: '/blog/webflow-vs-popular-alternatives',
        destination: '/blog/webflow-vendors-compared',
        permanent: true,
      },
      {
        source: '/blog/preview-cms-pages-blog-posts',
        destination: '/blog/webflow-best-cms-for-marketers',
        permanent: true,
      },
      // ─── Crawler-equity cleanup (2026-06-10 Cloudflare 404 audit) ─────
      // Verified live before adding: every source returned 404, every
      // destination returned 200 (curl checks 2026-06-10).
      // Two long-standing commitments from the 2026-06-01 AI-bot 404 log:
      {
        source: '/blog/citation-authority-is-the-new-backlink-strategy',
        destination: '/blog/how-to-become-a-trusted-llm-source',
        permanent: true,
      },
      {
        source: '/case-studies/toku-ai-cited',
        destination: '/case-studies/toku-ai-cited-pipeline',
        permanent: true,
      },
      // Literal "null" URLs — bots (meta-external et al.) request these
      // 90+ times/week; no null-slug post exists in Sanity, so the links
      // are external/hallucinated. Catch the equity instead of 404ing.
      {
        source: '/blog/null',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/case-studies/null',
        destination: '/case-studies',
        permanent: true,
      },
      // Removed Webflow-era case studies still crawled (41 + 5 hits/7d)
      {
        source: '/case-studies/beautify',
        destination: '/case-studies',
        permanent: true,
      },
      {
        source: '/case-studies/huntsworth',
        destination: '/case-studies',
        permanent: true,
      },
      // Killed Webflow guide still requested by Bing/meta crawlers;
      // nearest live intent match per the don't-410 rule.
      {
        source: '/blog/webflow-seo-optimization-guide',
        destination: '/blog/seo-vs-aeo-for-webflow',
        permanent: true,
      },
      // Content prune 2026-08-06: 26 Webflow-era pages with zero Google clicks and
      // zero AI citations over 6 months. 301 to the nearest topically relevant live
      // page per /blog/stop-410-url-decay-decision-tree — no 410s, every one of these
      // was indexed. Full audit: content-engine/.claude/docs/2026-08-06-loudface-content-prune.html
      {
        source: '/blog/webflow-vs-squarespace',
        destination: '/blog/webflow-vendors-compared',
        permanent: true,
      },
      {
        source: '/blog/webflow-vs-hubspot',
        destination: '/blog/webflow-vendors-compared',
        permanent: true,
      },
      {
        source: '/blog/webflow-vs-wordpress-com',
        destination: '/blog/webflow-vendors-compared',
        permanent: true,
      },
      {
        source: '/blog/webflow-vs-wordpress-org',
        destination: '/blog/webflow-vendors-compared',
        permanent: true,
      },
      {
        source: '/blog/webflow-vs-editorx',
        destination: '/blog/webflow-vendors-compared',
        permanent: true,
      },
      {
        source: '/blog/webflow-vs-wix-comparison',
        destination: '/blog/webflow-vs-wix-studio',
        permanent: true,
      },
      {
        source: '/blog/webflow-vs-framer-ultimate-showdown',
        destination: '/blog/webflow-vs-framer-for-b2b-saas-2026',
        permanent: true,
      },
      {
        source: '/blog/webflow-no-code-agencies',
        destination: '/blog/best-webflow-agencies',
        permanent: true,
      },
      {
        source: '/blog/webflow-success-story',
        destination: '/blog/best-webflow-agencies',
        permanent: true,
      },
      {
        source: '/blog/pitfalls-of-choosing-wrong-webflow-vendor',
        destination: '/blog/best-webflow-agencies',
        permanent: true,
      },
      {
        source: '/blog/is-webflow-good-for-seo',
        destination: '/blog/seo-vs-aeo-for-webflow',
        permanent: true,
      },
      {
        source: '/blog/understanding-webflows-cms-guide',
        destination: '/blog/webflow-best-cms-for-marketers',
        permanent: true,
      },
      {
        source: '/blog/ab-testing-setup-using-delta-reference-and-confidence-intervals',
        destination: '/blog/webflow-split-testing-setup',
        permanent: true,
      },
      {
        source: '/blog/building-custom-apps-in-webflow',
        destination: '/blog/ai-enhanced-webflow-development',
        permanent: true,
      },
      {
        source: '/blog/webflow-for-ecommerce',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/webflow-for-healthcare',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/webflow-for-fintech-why-it-outperforms-traditional-cms-platforms',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/is-webflow-good-for-small-businesses-heres-what-you-need-to-know',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/why-loudface-builds-ai-enhanced-seo-aeo-driven-webflow-systems-not-just-websites',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/best-webflow-tools-and-integrations',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/top-10-saas-tools-for-webflow',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/how-to-use-figma-to-webflow-plugin',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/convert-figma-designs-to-webflow-pages',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/webflow-connection-guide-google-analytics-and-search-console',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/use-webflow-as-your-marketing-funnel',
        destination: '/services/webflow',
        permanent: true,
      },
      {
        source: '/blog/mastering-webflow-guide',
        destination: '/services/webflow',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
