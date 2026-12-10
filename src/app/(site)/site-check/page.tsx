import type { Metadata } from 'next';
import './styles';
import { getHomeV11Content } from '@/lib/content-utils';
import { PAGE_LIMIT } from '@/lib/site-check/model';
import { SiteCheckPageV11 } from '../../site-check-v11/SiteCheckV11';
import { getHomeV11Data } from '../../home-v11/data';

const TITLE = 'Free Site Check: find broken links, buttons and pages';
const DESCRIPTION = `We read up to ${PAGE_LIMIT} pages of your site, open every link and image, and draw each page on a laptop and a phone. Every problem with a screenshot, in about ten minutes. Free.`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/site-check' },
  openGraph: { title: `${TITLE} | LoudFace`, description: DESCRIPTION, type: 'website', url: '/site-check', siteName: 'LoudFace', images: ['/opengraph-image'] },
  twitter: { card: 'summary_large_image', site: '@loudface', title: `${TITLE} | LoudFace`, description: DESCRIPTION, images: ['/opengraph-image'] },
};
export const revalidate = 3600;

export default async function SiteCheckPage() {
  const [home, data] = await Promise.all([getHomeV11Content(), getHomeV11Data()]);
  return <SiteCheckPageV11 home={home} data={data} />;
}
