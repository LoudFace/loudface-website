import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import '../styles';
import { getHomeV11Content } from '@/lib/content-utils';
import { accountChecks, getAccount } from '@/lib/site-check/store';
import { accountIdFromToken } from '@/lib/site-check/token';
import { SiteCheckAccountV11, SiteCheckLinkExpiredV11 } from '../../../site-check-v11/SiteCheckAccountV11';

/** The account page, opened from the emailed signed link (/api/site-check/open sets a cookie), which works for 7 days. */
export const metadata: Metadata = { title: 'Your Site Check account', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function SiteCheckAccountPage() {
  const token = (await cookies()).get('sc_account')?.value ?? '';
  const home = await getHomeV11Content();
  const accountId = accountIdFromToken(token);
  const account = accountId ? await getAccount(accountId) : null;
  if (!account) return <SiteCheckLinkExpiredV11 home={home} />;
  return <SiteCheckAccountV11 home={home} email={account.email} checks={await accountChecks(account.id)} />;
}
