import type { Metadata } from 'next';
import '../../../home-v11/home-v11.css';
import '../../../service-v11/service-v11.css';
import '../../../service-v11/cro-sections.css';
import '../../../service-v11/svc.css';
import '../../../audit-v11/audit.css';
import '../../../site-check-v11/site-check.css';
import { getHomeV11Content } from '@/lib/content-utils';
import { SiteCheckPageV11 } from '../../../site-check-v11/SiteCheckV11';
import { getHomeV11Data } from '../../../home-v11/data';

export const metadata: Metadata = { title: 'Site check preview', robots: { index: false, follow: false } };

/** Concept of the free Site Check landing (/site-check) for the Paper pick, before any live route exists. */
export default async function SiteCheckPreview() {
  const [home, data] = await Promise.all([getHomeV11Content(), getHomeV11Data()]);
  return <SiteCheckPageV11 home={home} data={data} />;
}
