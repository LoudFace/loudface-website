import { homeShare } from './og-v11/share';

// Node runtime (not edge): the image reads its fonts and photograph from /public, and only the Node runtime honors
// `revalidate` for ISR caching. Generated once and cached ~31 days.
export const revalidate = 2678400;
export const alt = 'LoudFace - SEO and AI Search Agency';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The site's default share card in v11 (og-v11/share.tsx): the homepage photograph with the line beside it. */
export default async function Image() {
  return homeShare({
    line: 'SEO and AI Search Agency',
    sub: 'SEO, AI search (AEO and GEO), content and conversion across your stack',
    url: 'www.loudface.co',
  });
}
