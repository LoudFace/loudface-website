## Key Patterns

### Server vs Client Components

Default is Server Component. Only add `'use client'` when you need interactivity, hooks, or browser APIs.

### CMS Data

- Uses **Sanity CMS** with GROQ queries. Project ID: `xjjjqhgt`, dataset: `production`.
- **Server Components**: Fetch via `src/lib/cms-data.ts` — GROQ projections return data in kebab-case to match existing TypeScript interfaces.
- **API routes** at `src/app/api/cms/[collection]/route.ts` proxy through the same GROQ queries.
- **Sanity Studio** embedded at `/studio` for content editing.
- Rich text is stored as raw HTML strings (not Portable Text) for backward compatibility.
- Images are on Sanity CDN (`cdn.sanity.io`) — GROQ projects them as `{ url, alt }` matching the `CmsImage` type.

### Static Content and the client inline editor — read before adding a page

Text content lives in JSON files under `src/data/content/`, one per page, read through the async getters in `src/lib/content-utils.ts`. Metadata reads `rawContent()`. Use `dangerouslySetInnerHTML` only when HTML content is genuinely expected (CMS content, JSON with `<br>` tags).

This site runs the client inline editor, live since 2026-09-17: a signed-in editor clicks text on the page, publishes, one commit lands on `main` in their name, and a light turns green once the public page carries the words. The rules that keep it working live in the `site-engineering` skill, `references/inline-editor.md`, section "Rules for every teammate and agent adding a page or content". Read them before adding a page, a content file or a key. The short form:

- Copy goes in JSON, never in a component. Keys are `[A-Za-z0-9_]`; never `name`, `id`, `slug`, or an attribute name (`alt`, `ariaLabel`, `placeholder`, `tooltip`); those are never editable.
- Never transform a content value in a component (`split`, `slice`, `toUpperCase`, `===`); shape it in the JSON.
- An article body is edited by sentence: the container carries `data-lf-body=""` and nothing else. No page carries editing code; the editor finds values by reading the page.
- Before pushing a page change: `npm run test:editor` and `node scripts/inline-edit-coverage.mjs <the routes you touched>`.
- Editors are the addresses in `LF_EDITOR_EMAILS` on Vercel. When someone says it is broken, open `/api/lf-edit/health` while signed in before reading env vars.
- Comments (2026-10-16): the Comment button or the C key pins a comment thread to whatever is clicked, and everyone signed in to the editor sees it. Comments live in the spine (`site_comments`, through the hooks worker's `/editor/comments`), never in this repo, so a comment never rebuilds the site. Pins find their element by `data-lf-id` first, so keep content ids stable. Runbook section "Comments pinned to the page".
- One click from the Team App (2026-10-16): Open site editor in the Team App posts a one-minute token sealed with `LF_TEAM_HANDOFF_SECRET` to `/api/lf-edit/handoff`; the route checks it, still checks `isAllowed`, and opens the editor session. Runbook section "One click from the Team App".

### Cal.com Booking

The booking modal is opened by `CalHandler.tsx`, which intercepts clicks on:
- `Button` component with `calTrigger` prop (preferred — sets `data-cal-trigger` automatically)
- Elements with `data-cal-trigger` attribute
- Links with `href="#book-modal"`
- Elements with `.btn-cta` class

`CalHandler` also loads Cal.com itself, on a booking click or on the first interaction after page load, so a click always opens the modal. Do not add a second embed script to a layout.

### Color Contrast

For dynamic backgrounds (CMS brand colors), use utilities from `src/lib/color-utils.ts`:
- `getContrastColors(bgColor)` — returns `{ textColor, mode, overlayColor }` (hue-matched, WCAG AA)
- `getContrastColor(bgColor)` — returns `'white'` or `'var(--color-surface-950)'` (simple)
- `getTintColors(color)` — returns `{ base, glow, clear, solid }`: a pale ground and a soft glow from a client's brand colour (the case study hero panel)

Never inline color math — always use these shared utilities.

### CMS Image Optimization

For CMS images (Sanity CDN URLs), use the helpers from `src/lib/image-utils.ts` — full helper list + usage examples live in `.claude/rules/component-patterns.md`. Local static images use `asset()` instead.

