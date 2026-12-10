'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';

/** The Site Check's interactive parts. Every request goes to /api/site-check/*; nothing secret reaches the browser. */

interface FormCopy {
  formSite: string;
  formSitePlaceholder: string;
  formEmail: string;
  formEmailPlaceholder: string;
  formCta: string;
  formNote: string;
}

async function postJson(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, data };
}

export function CheckForm({ c }: { c: FormCopy }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const { ok, data } = await postJson('/api/site-check/start', { site: form.get('site'), email: form.get('email') });
    if (ok && typeof data.id === 'string') {
      router.push(`/site-check/r/${data.id}`);
      return;
    }
    setError(typeof data.error === 'string' ? data.error : 'The check did not start. Please try again.');
    setBusy(false);
  }
  return (
    <form className="sc-form" onSubmit={submit}>
      <label><span>{c.formSite}</span><input name="site" required placeholder={c.formSitePlaceholder} inputMode="url" autoComplete="url" /></label>
      <label><span>{c.formEmail}</span><input name="email" type="email" required placeholder={c.formEmailPlaceholder} autoComplete="email" /></label>
      <button type="submit" className="v11-btn is-ink" disabled={busy}><span>{busy ? 'Starting the check…' : c.formCta}</span></button>
      {error ? <p className="sc-form-error" role="alert">{error}</p> : <p className="sc-form-note">{c.formNote}</p>}
    </form>
  );
}

export function CopyLink({ label }: { label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="v11-btn is-line" onClick={async () => { await navigator.clipboard.writeText(window.location.href); setCopied(true); }}>
      <span>{copied ? 'Link copied' : label}</span>
    </button>
  );
}

/** A running check's page looks again every 15 seconds, so the report appears without a reload. */
export function RefreshWhileRunning() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function NewApiKey() {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  async function make() {
    setError(null);
    const { ok, data } = await postJson('/api/site-check/key', {});
    if (ok && typeof data.apiKey === 'string') setKey(data.apiKey);
    else setError(typeof data.error === 'string' ? data.error : 'No key was made. Please try again.');
  }
  return (
    <div className="sc-key">
      {key ? (
        <>
          <pre className="sc-code">{key}</pre>
          <p className="sc-form-note">Copy it now: we keep only a fingerprint of it, so this page cannot show it again.</p>
          <button type="button" className="v11-btn is-ink" onClick={async () => { await navigator.clipboard.writeText(key); setCopied(true); }}>
            <span>{copied ? 'Copied' : 'Copy the key'}</span>
          </button>
        </>
      ) : (
        <button type="button" className="v11-btn is-ink" onClick={make}><span>Make a new API key</span></button>
      )}
      {error && <p className="sc-form-error" role="alert">{error}</p>}
    </div>
  );
}

export function AccountLinkForm() {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState('busy');
    setError(null);
    const { ok, data } = await postJson('/api/site-check/account-link', { email: new FormData(e.currentTarget).get('email') });
    if (ok) setState('sent');
    else {
      setError(typeof data.error === 'string' ? data.error : 'We could not send the email. Please try again.');
      setState('idle');
    }
  }
  if (state === 'sent') return <p className="sc-sent">Sent. The link is in your inbox and works for 7 days.</p>;
  return (
    <form className="sc-form sc-form-inline" onSubmit={submit}>
      <label><span>Work email</span><input name="email" type="email" required placeholder="jane@acme.com" autoComplete="email" /></label>
      <button type="submit" className="v11-btn is-ink" disabled={state === 'busy'}><span>Email me my account link</span></button>
      {error && <p className="sc-form-error" role="alert">{error}</p>}
    </form>
  );
}
