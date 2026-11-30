import { handleDocumentTelemetry } from '@/lib/proposal-telemetry-handler';

/**
 * First-party cookieless telemetry beacon for /p/<token>.
 * Hosted under /p/[token]/telemetry so the browser automatically sends the
 * Path=/p/<token> httpOnly access cookie without widening its cookie path.
 */
export const dynamic = 'force-dynamic';

export function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  return handleDocumentTelemetry('proposal', request, context);
}
