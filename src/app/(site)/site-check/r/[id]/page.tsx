import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import '../../styles';
import { getHomeV11Content } from '@/lib/content-utils';
import { getCheck } from '@/lib/site-check/store';
import { SiteCheckReportV11, SiteCheckStatusV11, checkReport } from '../../../../site-check-v11/SiteCheckV11';

/** One check's report. Anyone with the link can open it (the id is 16 random characters); search engines may not. */
export const metadata: Metadata = { title: 'Site check report', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function SiteCheckReportPage({ params }: { params: Promise<{ id: string }> }) {
  const [check, home] = await Promise.all([getCheck((await params).id), getHomeV11Content()]);
  if (!check) notFound();
  return check.status === 'finished'
    ? <SiteCheckReportV11 home={home} x={checkReport(check)} />
    : <SiteCheckStatusV11 home={home} check={check} />;
}
