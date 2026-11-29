/** The one public contact address: footer, contact page, legal pages, JSON-LD and the ChatGPT business profile. */
export const CONTACT_EMAIL = 'contact@loudface.co';

const INTERNAL_EMAIL_DOMAIN = '@loudface.co';

/** True for LoudFace team addresses so internal QA submissions never pollute leads or analytics. */
export function isInternalEmail(email: string | undefined | null): boolean {
  return typeof email === 'string' && email.trim().toLowerCase().endsWith(INTERNAL_EMAIL_DOMAIN);
}
