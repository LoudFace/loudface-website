import type { Metadata } from 'next';
import '../../../home-v11/home-v11.css';
import '../../../service-v11/service-v11.css';
import '../../../service-v11/cro-sections.css';
import '../../../service-v11/svc.css';
import '../../../audit-v11/audit.css';
import '../../../site-check-v11/site-check.css';
import { getHomeV11Content } from '@/lib/content-utils';
import { SiteCheckReportV11, exampleReport } from '../../../site-check-v11/SiteCheckV11';

export const metadata: Metadata = { title: 'Site check report preview', robots: { index: false, follow: false } };

/** Concept of a finished Site Check report for the Paper pick, drawn with the example's findings. */
export default async function SiteCheckReportPreview() {
  return <SiteCheckReportV11 home={await getHomeV11Content()} x={exampleReport()} />;
}
