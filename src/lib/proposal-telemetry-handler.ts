import 'server-only';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getPostHogServer } from '@/lib/posthog-server';
import { isProposalLive, verifyAccessCookie } from '@/lib/proposal-access';
import { processProposalTelemetry } from '@/lib/proposal-telemetry';
import {
  auditCookieName,
  INTERNAL_VIEWER_COOKIE,
  proposalCookieName,
  type DocumentSurface,
} from '@/lib/proposal-token';
import {
  fetchAuditGate,
  fetchAuditMeta,
  fetchProposalGate,
  fetchProposalMeta,
} from '@/sanity/lib/proposalsClient';

const SURFACE_CONFIG = {
  proposal: {
    cookieName: proposalCookieName,
    fetchGate: fetchProposalGate,
    fetchMetadata: fetchProposalMeta,
  },
  audit: {
    cookieName: auditCookieName,
    fetchGate: fetchAuditGate,
    fetchMetadata: fetchAuditMeta,
  },
} as const;

export async function handleDocumentTelemetry(
  surface: DocumentSurface,
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  const { token } = await context.params;
  const [cookieStore, body] = await Promise.all([
    cookies(),
    request.json().catch(() => null),
  ]);
  const config = SURFACE_CONFIG[surface];

  const result = await processProposalTelemetry({
    surface,
    token,
    body,
    accessCookieValue: cookieStore.get(config.cookieName(token))?.value,
    internalCookieValue: cookieStore.get(INTERNAL_VIEWER_COOKIE)?.value,
    isLive: isProposalLive,
    verifyCookie: verifyAccessCookie,
    fetchGate: config.fetchGate,
    fetchMetadata: config.fetchMetadata,
    getPostHog: getPostHogServer,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: result.status });
  }
  return new NextResponse(null, { status: result.status });
}
