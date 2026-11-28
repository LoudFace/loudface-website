import { redirect } from 'next/navigation';
import { clearEditorSession } from '@/lib/inline-edit/session';
import { editorOffResponse } from '@/lib/inline-edit/guard';

export async function GET() {
  const off = editorOffResponse();
  if (off) return off;

  await clearEditorSession();
  redirect('/');
}
