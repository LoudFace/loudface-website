import 'server-only';
import { SITE_ORIGIN } from '@/lib/agent-policy';
import { escapeHtml } from '@/lib/inline-edit/signin-mail-html';
import { hostOf, reportUrl, type Check } from './model';
import { accountLinkToken } from './token';

/**
 * The Site Check's two emails, both asked for by the person who gets them: the report is ready (or the check
 * failed), and the link into their account. Sent from LoudFace, not as a person.
 */

const FROM = 'LoudFace Site Check <sitecheck@mail.loudface.co>';
const REPLY_TO = 'contact@loudface.co';

const accountUrl = (accountId: string) => `${SITE_ORIGIN}/api/site-check/open?t=${encodeURIComponent(accountLinkToken(accountId))}`;

async function send(to: string, subject: string, lines: { text: string; href?: string }[], idempotencyKey?: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY is not set');
  const html = `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1040;max-width:520px">${lines
    .map((l) => (l.href
      ? `<p><a href="${escapeHtml(l.href)}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#1a1040;color:#ffffff;text-decoration:none">${escapeHtml(l.text)}</a></p>`
      : `<p>${escapeHtml(l.text)}</p>`))
    .join('')}</div>`;
  const text = lines.map((l) => (l.href ? `${l.text}: ${l.href}` : l.text)).join('\n\n');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject, html, text }),
  });
  if (!res.ok) throw new Error(`Resend refused the site check email: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

export function sendCheckDone(check: Check, email: string): Promise<void> {
  if (check.status === 'running') throw new Error('a running check has no result to send');
  const host = hostOf(check.site);
  const lines = check.status === 'finished'
    ? [
      { text: check.result.findings.length
        ? `We checked ${check.result.pages_checked} pages on ${host} and found ${check.result.findings.length} ${check.result.findings.length === 1 ? 'problem' : 'problems'}, each with the page it is on.`
        : `We checked ${check.result.pages_checked} pages on ${host} and found nothing broken.` },
      { text: 'Open the report', href: reportUrl(check.id) },
      { text: `To run checks from your own code or Zapier, get an API key at ${SITE_ORIGIN}/site-check/docs#key.` },
    ]
    : [
      { text: `The check of ${host} did not finish: ${check.reason}` },
      { text: 'See the details', href: reportUrl(check.id) },
    ];
  const subject = check.status === 'finished'
    ? `Site check: ${check.result.findings.length} ${check.result.findings.length === 1 ? 'problem' : 'problems'} on ${host}`
    : `Site check: the check of ${host} did not finish`;
  return send(email, subject, lines, `site-check-done-${check.id}`);
}

export function sendAccountLink(accountId: string, email: string): Promise<void> {
  return send(email, 'Your LoudFace Site Check account', [
    { text: 'Here is the link into your Site Check account. It shows your past checks and your API key, and it works for 7 days.' },
    { text: 'Open your account', href: accountUrl(accountId) },
    { text: 'If you did not ask for this, you can ignore this email.' },
  ]);
}
