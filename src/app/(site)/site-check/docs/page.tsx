import type { Metadata } from 'next';
import '../styles';
import { getHomeV11Content } from '@/lib/content-utils';
import { SiteCheckDocsV11 } from '../../../site-check-v11/SiteCheckAccountV11';

export const metadata: Metadata = {
  title: 'Site Check API docs',
  description: 'Start a LoudFace Site Check from your own code or Zapier and read every problem it found, with screenshots.',
  alternates: { canonical: '/site-check/docs' },
};
export const revalidate = 3600;

export default async function SiteCheckDocsPage() {
  return <SiteCheckDocsV11 home={await getHomeV11Content()} />;
}
