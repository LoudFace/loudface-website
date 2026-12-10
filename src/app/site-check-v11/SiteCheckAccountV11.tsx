import type { ReactNode } from 'react';
import type { HomeV11Content } from '@/lib/content-utils';
import { SITE_ORIGIN } from '@/lib/agent-policy';
import { CHECKS_PER_ACCOUNT_PER_DAY, PAGE_LIMIT, hostOf, type Check } from '@/lib/site-check/model';
import { FooterV11 } from '../home-v11/FooterV11';
import { Reveal } from '../home-v11/Reveal';
import { Eyebrow } from '../home-v11/ui';
import { AccountLinkForm, NewApiKey } from './SiteCheckClient';

/**
 * The Site Check's account page (/site-check/account, reached by an emailed signed link) and its public API docs
 * (/site-check/docs). Built in the approved report page's language: the light hero, then warm sections of white
 * cards, the API window's dark code blocks.
 */

function Page({ home, children }: { home: HomeV11Content; children: ReactNode }) {
  return (
    <div className="v11 au sc">
      {children}
      <FooterV11 c={home.footer} ratings={home.testimonials.ratings} />
      <Reveal />
    </div>
  );
}

function Hero({ eyebrow, title, ghost, children }: { eyebrow: string; title: string; ghost: string; children?: ReactNode }) {
  return (
    <section className="au-hero sc-rhero" data-hero="light">
      <div className="v11-wrap">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1>{title} <span className="ghost">{ghost}</span></h1>
        {children}
      </div>
    </section>
  );
}

const STATUS: Record<Check['status'], string> = { running: 'Running', finished: 'Finished', failed: 'Did not finish' };
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

export function SiteCheckAccountV11({ home, email, checks }: { home: HomeV11Content; email: string; checks: Check[] }) {
  return (
    <Page home={home}>
      <Hero eyebrow={`Site check · ${email}`} title="Your Site Check account." ghost="Your checks and your API key." />
      <section className="v11-sec v11-warm sc-rbody">
        <div className="v11-wrap sc-acct">
          <article className="sc-line">
            <h3>API key</h3>
            <p>Use it to start checks from your own code or from Zapier. Making a new key stops the old one working. <a href="/site-check/docs">Read the API docs</a>.</p>
            <NewApiKey />
          </article>
          <article className="sc-line">
            <h3>Your checks</h3>
            {checks.length === 0
              ? <p>No checks yet. <a href="/site-check#check-form">Run your first one</a>.</p>
              : (
                <ul className="sc-hist">
                  {checks.map((c) => (
                    <li key={c.id}>
                      <a href={`/site-check/r/${c.id}`}>{hostOf(c.site)}</a>
                      <span>{c.status === 'finished' ? `${c.result.findings.length} ${c.result.findings.length === 1 ? 'problem' : 'problems'}` : STATUS[c.status]}</span>
                      <span>{DAY.format(new Date(c.createdAt))} UTC</span>
                    </li>
                  ))}
                </ul>
              )}
          </article>
        </div>
      </section>
    </Page>
  );
}

export function SiteCheckLinkExpiredV11({ home }: { home: HomeV11Content }) {
  return (
    <Page home={home}>
      <Hero eyebrow="Site check" title="This link has run out." ghost="We can send you a new one.">
        <div className="sc-acct-form"><AccountLinkForm /></div>
      </Hero>
    </Page>
  );
}

/* ── the API docs ── */

function Endpoint({ id, method, path, children }: { id: string; method: string; path: string; children: ReactNode }) {
  return (
    <article className="sc-line sc-doc" id={id}>
      <h3><span className="sc-verb">{method}</span> {path}</h3>
      {children}
    </article>
  );
}

const START = `curl ${SITE_ORIGIN}/api/v1/checks \\
  -H "Authorization: Bearer $LOUDFACE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"url": "acme.com"}'`;
const STARTED = `HTTP/1.1 202 Accepted
{
  "id": "k3v9q2m8x1p7r4ta",
  "status": "running",
  "site": "https://acme.com/",
  "created_at": "2026-12-10T09:04:11.020Z",
  "report_url": "${SITE_ORIGIN}/site-check/r/k3v9q2m8x1p7r4ta"
}`;
const FINISHED = `{
  "id": "k3v9q2m8x1p7r4ta",
  "status": "finished",
  "site": "https://acme.com/",
  "created_at": "2026-12-10T09:04:11.020Z",
  "finished_at": "2026-12-10T09:13:52.448Z",
  "report_url": "${SITE_ORIGIN}/site-check/r/k3v9q2m8x1p7r4ta",
  "pages_checked": 49,
  "links_checked": 1240,
  "problems": 1,
  "findings": [
    {
      "severity": "high",
      "kind": "dead_button",
      "title": "\\"Start free trial\\" does nothing when clicked",
      "page_url": "https://acme.com/",
      "device": "desktop",
      "evidence": "Pressed twice: the page did not change, open anything or go anywhere.",
      "target_url": null,
      "http_status": null,
      "screenshot_url": "${SITE_ORIGIN}/api/site-check/shot/k3v9q2m8x1p7r4ta/0"
    }
  ]
}`;
const LIST = `curl "${SITE_ORIGIN}/api/v1/checks?done=true&limit=10" \\
  -H "Authorization: Bearer $LOUDFACE_API_KEY"`;
const ME = `curl ${SITE_ORIGIN}/api/v1/me -H "Authorization: Bearer $LOUDFACE_API_KEY"
{ "email": "jane@acme.com" }`;
const ERROR = `HTTP/1.1 429 Too Many Requests
{ "error": "You have used today’s free check. You can run the next one tomorrow (UTC)." }`;

const FIELDS: [string, string][] = [
  ['id', 'The check, 16 lowercase letters and digits.'],
  ['status', '"running", then "finished" or "failed".'],
  ['site', 'The address the check started from.'],
  ['report_url', 'The report page. Anyone with the link can open it.'],
  ['finished_at', 'When it finished or failed. Absent while running.'],
  ['reason', 'Why it failed, in a sentence. Only on "failed".'],
  ['pages_checked, links_checked', 'How many pages were read and how many links and images were opened.'],
  ['problems', 'The number of findings.'],
  ['findings[].severity', '"high" (a visitor cannot do what the page asks), "medium" or "low".'],
  ['findings[].kind', 'What was found, for example broken_link, broken_image, dead_button, broken_form, visual, script_error.'],
  ['findings[].page_url, device', 'The page it is on, and "desktop" or "phone" when it was seen in the browser.'],
  ['findings[].evidence', 'What the check saw, in a sentence.'],
  ['findings[].target_url, http_status', 'For a broken link or image: where it points and what that answered.'],
  ['findings[].screenshot_url', 'A JPEG of the problem outlined in red, or null. Kept for 30 days.'],
];

export function SiteCheckDocsV11({ home }: { home: HomeV11Content }) {
  return (
    <Page home={home}>
      <Hero eyebrow="Site check · API" title="The Site Check API." ghost="Start a check, read what it found.">
        <p className="sc-doc-lede">
          A check reads up to {PAGE_LIMIT} pages of a site, opens every link and image on them, and draws each page on a laptop
          and a phone. It takes about ten minutes. Each API key runs {CHECKS_PER_ACCOUNT_PER_DAY} free check a day.
        </p>
      </Hero>
      <section className="v11-sec v11-warm sc-rbody">
        <div className="v11-wrap sc-docs">
          <article className="sc-line sc-doc" id="key">
            <h3>Your API key</h3>
            <p>Send it on every request as <code>Authorization: Bearer lf_sc_…</code>. We email you the link to your account, where you make the key.</p>
            <AccountLinkForm />
          </article>
          <Endpoint id="start" method="POST" path="/api/v1/checks">
            <p>Starts a check. Body: <code>{'{"url": "acme.com"}'}</code>. Answers <code>202</code> with the check, still running.</p>
            <pre className="sc-code">{START}</pre>
            <pre className="sc-code">{STARTED}</pre>
          </Endpoint>
          <Endpoint id="read" method="GET" path="/api/v1/checks/{id}">
            <p>One check. Ask every minute or so; once <code>status</code> is <code>finished</code> it carries the findings.</p>
            <pre className="sc-code">{FINISHED}</pre>
          </Endpoint>
          <Endpoint id="list" method="GET" path="/api/v1/checks">
            <p>Checks started through the API with your key, newest first. <code>done=true</code> leaves out the ones still running; <code>limit</code> is 1 to 50 (25 by default).</p>
            <pre className="sc-code">{LIST}</pre>
          </Endpoint>
          <Endpoint id="me" method="GET" path="/api/v1/me">
            <p>Who the key belongs to. Use it to test a key.</p>
            <pre className="sc-code">{ME}</pre>
          </Endpoint>
          <article className="sc-line sc-doc" id="fields">
            <h3>Fields</h3>
            <dl className="sc-fields">{FIELDS.map(([k, v]) => <div key={k}><dt><code>{k}</code></dt><dd>{v}</dd></div>)}</dl>
          </article>
          <article className="sc-line sc-doc" id="errors">
            <h3>Errors</h3>
            <p>Every error answers JSON with an <code>error</code> sentence: <code>400</code> for a bad body, <code>401</code> for a missing or unknown key, <code>404</code> for a check that is not yours, <code>429</code> when today’s free check is used.</p>
            <pre className="sc-code">{ERROR}</pre>
          </article>
          <article className="sc-line sc-doc" id="zapier">
            <h3>Zapier</h3>
            <p>The LoudFace app on Zapier has an action, <b>Run a site check</b>, and a trigger, <b>Site check finished</b>. Connect it with your API key, then send the problems to Slack, email or your task list when a check finishes.</p>
          </article>
        </div>
      </section>
    </Page>
  );
}
