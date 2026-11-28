/**
 * "Is this site set up to publish?" — one page of yes or no.
 *
 * Every question here has cost someone a debugging session: a missing branch, a
 * misspelled credential, a sender that was never set. The answer is booleans
 * and names only. No token, no key and no secret is ever in the response, and a
 * signed-in editor is required, so this is not a way to fingerprint the site.
 */
import { clearEditorSession, currentActiveMember, owners } from '@/lib/inline-edit/session';
import { isOwner } from '@/lib/inline-edit/editors-list';
import { editorOffResponse, inlineEditingEnabled } from '@/lib/inline-edit/guard';
import { mode } from '@/lib/inline-edit/content-store';
import { hasGitHubCredentials, repoFromEnv } from '@/lib/inline-edit/github';
import { loadEditors } from '@/lib/inline-edit/editors';
import { resendKey } from '@/lib/inline-edit/mail-config';

export async function GET() {
  const off = editorOffResponse();
  if (off) return off;

  const editor = await currentActiveMember();
  if (!editor) {
    await clearEditorSession();
    return Response.json({ error: 'Sign in first' }, { status: 401 });
  }

  const repo = repoFromEnv();
  // Which copy of the editor list answered matters: 'bundled' means the branch
  // head could not be read, so an invite made in the last minutes may not work
  // yet. 'github' is the live one.
  const { list, source } = await loadEditors();
  return Response.json({
    // Who is asking. An owner may change who edits the site; an invited editor
    // may not, and the panel hides the buttons rather than letting them fail.
    you: { owner: isOwner(owners(), editor) },
    inlineEditingEnabled: inlineEditingEnabled(),
    store: mode(),
    github: {
      credentials: hasGitHubCredentials(),
      token: Boolean(process.env.LF_GITHUB_TOKEN),
      app: Boolean(
        process.env.LF_GITHUB_APP_ID &&
          process.env.LF_GITHUB_APP_PRIVATE_KEY &&
          process.env.LF_GITHUB_INSTALLATION_ID,
      ),
      repo: repo ? `${repo.owner}/${repo.name}` : null,
      branch: repo?.branch ?? null,
    },
    editors: { owners: owners().length, invited: list.editors.length, source },
    email: { sender: Boolean(process.env.LF_EDIT_FROM), resendKey: Boolean(resendKey()) },
    siteUrl: Boolean(process.env.LF_SITE_URL),
    sanityWriteToken: Boolean(process.env.LF_SANITY_WRITE_TOKEN),
    // Replacing a picture from the page. It needs nothing of its own: a Sanity
    // image rides on `sanityWriteToken`, a content image on the GitHub
    // credentials above, so this says the route is here and nothing more.
    imageUploads: true,
  });
}
