import { handleDocumentTelemetry } from '@/lib/proposal-telemetry-handler';

/**
 * First-party cookieless telemetry beacon for /a/<token>.
 * Hosted under /a/[token]/telemetry so the browser automatically sends the
 * Path=/a/<token> httpOnly access cookie without widening its cookie path.
 */
export const dynamic = 'force-dynamic';

export function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  return handleDocumentTelemetry('audit', request, context);
}
