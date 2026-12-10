import type { ReactNode } from 'react';
import type { HomeV11Content } from '@/lib/content-utils';
import { PAGE_LIMIT, hostOf, orderedFindings, safeHref, shotPath, toSeverity, type Check, type Severity } from '@/lib/site-check/model';
import { Closing } from '../home-v11/Closing';
import { FooterV11 } from '../home-v11/FooterV11';
import { LogoGrid } from '../home-v11/LogoGrid';
import { Reveal } from '../home-v11/Reveal';
import { Eyebrow, LfMark, img } from '../home-v11/ui';
import { IndustryVoices } from '../seo-for-v11/voices';
import type { HomeV11Data } from '../home-v11/data';
import content from '@/data/content/site-check.json';
import { CheckForm, CopyLink, RefreshWhileRunning } from './SiteCheckClient';

/**
 * The Site Check landing page (/site-check), the report page for a finished check (/site-check/r/<id>) and the
 * running/failed page, in the v11 design. The example report's screenshots are the checker's real output on a
 * sample site with planted faults. Text from a checked site is only ever rendered as React text.
 */

type C = typeof content;
const SEVERITY_WORD: Record<Severity, string> = { high: 'Fix first', medium: 'Fix soon', low: 'When you can' };

/** One problem as the report draws it, from the example or from a real check. */
interface FindingView {
  severity: Severity;
  title: string;
  where: string;
  evidence: string | null;
  href: string | null;
  shot: { src: string; width?: number; height?: number; phone: boolean } | null;
}

/** Everything the report page and the report window need. */
export interface ReportView {
  label: string;
  host: string;
  headline: string;
  headlineGhost: string;
  checked: string;
  summary: { label: string; value: string; tone?: string }[];
  findings: FindingView[];
}

const pathOf = (url: string | null) => {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.pathname === '/' ? 'Home page' : u.pathname;
  } catch {
    return url;
  }
};
const DEVICE: Record<string, string> = { desktop: 'laptop', phone: 'phone' };
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const say = (n: number) => NUMBER_WORDS[n] ?? String(n);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

export function exampleReport(): ReportView {
  const x = content.example;
  return {
    label: x.label,
    host: x.site,
    headline: content.report.headline,
    headlineGhost: content.report.headlineGhost,
    checked: content.report.checked,
    summary: x.summary,
    findings: x.findings.map((f) => ({
      severity: toSeverity(f.severity),
      title: f.title,
      where: f.where,
      evidence: f.evidence,
      href: null,
      shot: 'shot' in f && f.shot ? { src: img(f.shot), width: f.shotWidth, height: f.shotHeight, phone: f.shotWidth < 600 } : null,
    })),
  };
}

/** The report for a finished check. */
export function checkReport(check: Extract<Check, { status: 'finished' }>): ReportView {
  const r = check.result;
  const host = hostOf(check.site);
  const n = r.findings.length;
  const high = r.findings.filter((f) => f.severity === 'high').length;
  return {
    label: 'Report',
    host,
    headline: n ? `${plural(n, 'problem', 'problems')} on ${host}.` : `Nothing broken on ${host}.`,
    headlineGhost: !n
      ? `We read ${plural(r.pages_checked, 'page', 'pages')} and opened every link on them.`
      : high ? `${say(high)} of them ${high === 1 ? 'stops' : 'stop'} a visitor.` : 'None stops a visitor, but each is worth fixing.',
    checked: `Checked ${DATE.format(new Date(check.finishedAt))} UTC`,
    summary: [
      { label: 'Pages read', value: String(r.pages_checked) },
      { label: 'Links and images opened', value: r.links_checked.toLocaleString('en-US') },
      { label: 'Problems', value: String(n), ...(n ? { tone: 'bad' } : {}) },
    ],
    findings: orderedFindings(r.findings).map(({ finding: f, index }) => ({
      severity: f.severity,
      title: f.title,
      where: [pathOf(f.page_url), f.device ? DEVICE[f.device] ?? f.device : null].filter(Boolean).join(' · '),
      evidence: f.evidence,
      href: safeHref(f.page_url),
      shot: f.screenshot_url ? { src: shotPath(check.id, index), phone: f.device === 'phone' } : null,
    })),
  };
}

function WindowHead({ title, meta }: { title: string; meta: string }) {
  return (
    <div className="au-rep-head">
      <span className="is-brand"><LfMark size={16} /><span>{title}</span></span>
      <span className="is-meta">{meta}</span>
    </div>
  );
}

function Mark({ severity }: { severity: Severity }) {
  return <span className={`sc-mark is-${severity}`} aria-label={SEVERITY_WORD[severity]} />;
}

function Shot({ f, size = 'window' }: { f: FindingView; size?: 'window' | 'page' }) {
  if (!f.shot) return null;
  return (
    <figure className={`sc-shot is-${size} ${f.shot.phone ? 'is-phone' : 'is-wide'}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={f.shot.src} alt={`Screenshot: ${f.title}`} width={f.shot.width} height={f.shot.height} loading="lazy" />
    </figure>
  );
}

function Row({ f }: { f: FindingView }) {
  return (
    <div className="sc-row">
      <Mark severity={f.severity} />
      <div><div className="is-t">{f.title}</div><div className="is-w">{f.where}</div></div>
    </div>
  );
}

/** The report window: the summary, the first problem open with its screenshot, the rest as rows. */
export function CheckWindow({ x, title }: { x: ReportView; title: string }) {
  const [first, ...rest] = x.findings;
  return (
    <div className="au-rep sc-win">
      <WindowHead title={title} meta={`${x.label} · ${x.host}`} />
      <div className="sc-sum">
        {x.summary.map((s) => (
          <div key={s.label} className={`sc-sum-cell ${s.tone ? `is-${s.tone}` : ''}`}>
            <span className="is-v">{s.value}</span>
            <span className="is-k">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="sc-open">
        <div className="sc-row is-open">
          <Mark severity={first.severity} />
          <div><div className="is-t">{first.title}</div><div className="is-w">{first.where}</div></div>
        </div>
        <Shot f={first} />
        {first.evidence && <p className="sc-ev">{first.evidence}</p>}
      </div>
      <div className="sc-rows">{rest.map((f) => <Row key={f.title} f={f} />)}</div>
    </div>
  );
}

/** One problem at true size: what the report says beside what the check saw. */
function ProblemWindow({ f, x, title }: { f: FindingView; x: ReportView; title: string }) {
  return (
    <div className="au-rep sc-win">
      <WindowHead title={title} meta={`${x.label} · ${x.host}`} />
      <div className="sc-row is-open is-top">
        <Mark severity={f.severity} />
        <div><div className="is-t">{f.title}</div><div className="is-w">{f.where}</div></div>
      </div>
      <Shot f={f} />
      {f.evidence && <p className="sc-ev">{f.evidence}</p>}
    </div>
  );
}

/** The API, drawn as the request and the answer a developer sees. */
function ApiWindow() {
  const request = `curl https://www.loudface.co/api/v1/checks \\
  -H "Authorization: Bearer lf_sc_••••••••" \\
  -H "Content-Type: application/json" \\
  -d '{"url": "acme.example"}'`;
  const answer = `{
  "id": "k3v9q2m8x1p7r4ta",
  "status": "finished",
  "site": "https://acme.example/",
  "pages_checked": 49,
  "problems": 5,
  "findings": [
    {
      "severity": "high",
      "title": "\\"Book a demo\\" is covered by another block",
      "page_url": "https://acme.example/",
      "device": "phone",
      "screenshot_url": "https://www.loudface.co/…"
    },
    …
  ]
}`;
  return (
    <div className="au-rep sc-api">
      <WindowHead title="API" meta="Start a check · read the result" />
      <div className="sc-api-k">Request</div>
      <pre className="sc-code">{request}</pre>
      <div className="sc-api-k">Answer, about ten minutes later</div>
      <pre className="sc-code">{answer}</pre>
    </div>
  );
}

function Page({ home, children }: { home: HomeV11Content; children: ReactNode }) {
  return (
    <div className="v11 au sc">
      {children}
      <FooterV11 c={home.footer} ratings={home.testimonials.ratings} />
      <Reveal />
    </div>
  );
}

export function SiteCheckPageV11({ home, data }: { home: HomeV11Content; data: HomeV11Data | null }) {
  const c: C = content;
  const example = exampleReport();
  return (
    <Page home={home}>
      <section className="au-hero" data-hero="light">
        <div className="v11-wrap au-hero-grid">
          <div className="au-hero-copy">
            <Eyebrow>{c.hero.eyebrow}</Eyebrow>
            <h1>{c.hero.headline} <span className="ghost">{c.hero.headlineGhost}</span></h1>
            <p className="au-sub">{c.hero.sub}</p>
            <div className="au-form" id="check-form"><CheckForm c={c.hero} /></div>
            <div className="au-gets">
              <h2>{c.hero.benefitsTitle}</h2>
              <ul>{c.hero.benefits.map((b) => <li key={b}>{b}</li>)}</ul>
            </div>
          </div>
          <figure className="au-pic">
            <div className="au-ground"><CheckWindow x={example} title={c.example.title} /></div>
            <figcaption>{c.example.caption}</figcaption>
          </figure>
        </div>
      </section>

      <LogoGrid c={home.logos} />

      <section className="v11-sec v11-warm">
        <div className="v11-wrap au-problem">
          <div>
            <h2 className="v11-h2">{c.problem.title}</h2>
            <p className="au-lede">{c.problem.p1}</p>
            <p>{c.problem.p2}</p>
            <p className="is-strong">{c.problem.p3}</p>
            <h3>{c.problem.revealsTitle}</h3>
            <ul className="au-reveals">{c.problem.reveals.map((r) => <li key={r}>{r}</li>)}</ul>
            <a href="#check-form" className="v11-btn is-ink"><span>{c.problem.cta}</span></a>
          </div>
          <div className="au-q-pic"><ProblemWindow f={example.findings[1]} x={example} title={c.example.title} /></div>
        </div>
      </section>

      <section className="v11-sec v11-white">
        <div className="v11-wrap au-problem sc-api-sec">
          <div>
            <Eyebrow>{c.api.eyebrow}</Eyebrow>
            <h2 className="v11-h2">{c.api.title}</h2>
            <p className="au-lede">{c.api.p1}</p>
            <p>{c.api.p2}</p>
            <div className="sc-api-ctas">
              <a href="/site-check/docs" className="v11-btn is-ink"><span>{c.api.docs}</span></a>
              <a href="/site-check/docs#zapier" className="v11-btn is-line"><span>{c.api.zap}</span></a>
            </div>
          </div>
          <div className="sc-plate"><ApiWindow /></div>
        </div>
      </section>

      <section className="v11-sec v11-warm">
        <div className="v11-wrap">
          <div className="sv-head">
            <div>
              <Eyebrow>{home.testimonials.eyebrow}</Eyebrow>
              <h2 className="v11-h2" dangerouslySetInnerHTML={{ __html: home.testimonials.heading }} />
            </div>
          </div>
          <IndustryVoices t={home.testimonials} data={data} avoid={[]} />
        </div>
      </section>

      <section className="v11-sec v11-white">
        <div className="v11-wrap v11-faq">
          <div className="v11-faq-head"><h2 className="v11-h2">{c.faq.title}</h2></div>
          <div className="v11-faq-list">
            {c.faq.items.map((f, i) => (
              <details key={f.question} className="v11-faq-item" open={i === 0}>
                <summary><span>{f.question}</span><span className="v11-faq-plus" aria-hidden="true" /></summary>
                <div className="v11-faq-a">{f.answer}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="v11-closing au-closing">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img('closing-terrain-1920.webp')} srcSet={`${img('closing-terrain-1280.webp')} 1280w, ${img('closing-terrain-1920.webp')} 1920w, ${img('closing-terrain-2560.webp')} 2560w`} sizes="(max-width: 767px) 820px, 100vw" alt="" className="v11-closing-bg" loading="lazy" />
        <div className="v11-wrap au-closing-grid">
          <div>
            <Eyebrow dot="#ffffff" color="#dcd9fe">{c.hero.eyebrow}</Eyebrow>
            <h2 className="v11-closing-h2">{c.final.title}</h2>
            <p className="v11-closing-lede">{c.final.note}</p>
          </div>
          <div className="au-form is-card"><CheckForm c={c.hero} /></div>
        </div>
      </section>
    </Page>
  );
}

function FindingCard({ f }: { f: FindingView }) {
  const where = f.href ? <a href={f.href} rel="nofollow noopener noreferrer" target="_blank">{f.where}</a> : f.where;
  if (f.shot) {
    return (
      <article className="sc-card">
        <div className="sc-card-copy">
          <h3>{f.title}</h3>
          <div className="is-w">{where}</div>
          {f.evidence && <p>{f.evidence}</p>}
        </div>
        <Shot f={f} size="page" />
      </article>
    );
  }
  return (
    <article className="sc-line">
      <h3>{f.title}</h3>
      <div className="is-w">{where}</div>
      {f.evidence && <p>{f.evidence}</p>}
    </article>
  );
}

function ReportHero({ eyebrow, headline, ghost, meta, children }: { eyebrow: string; headline: string; ghost: string; meta: ReactNode; children?: ReactNode }) {
  return (
    <section className="au-hero sc-rhero" data-hero="light">
      <div className="v11-wrap">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1>{headline} <span className="ghost">{ghost}</span></h1>
        <div className="sc-rmeta">{meta}</div>
        {children}
      </div>
    </section>
  );
}

function ReportClosing({ home }: { home: HomeV11Content }) {
  return <Closing c={{ ...home.closing, heading: content.report.closingTitle, agenda: [] }} lede={content.report.closingLede} />;
}

/** A finished check's report (or the example's, on the preview route). */
export function SiteCheckReportV11({ home, x }: { home: HomeV11Content; x: ReportView }) {
  const c = content.report;
  return (
    <Page home={home}>
      <ReportHero
        eyebrow={`${c.eyebrow} · ${x.host}`}
        headline={x.headline}
        ghost={x.headlineGhost}
        meta={<>
          <span>{x.checked}</span>
          <span className="sc-rbtns">
            <a href="/site-check#check-form" className="v11-btn is-ink"><span>{c.again}</span></a>
            <CopyLink label={c.share} />
          </span>
        </>}
      >
        <div className="sc-rsum">
          {x.summary.map((s) => (
            <div key={s.label} className={`sc-rsum-cell ${s.tone ? `is-${s.tone}` : ''}`}>
              <span className="is-v">{s.value}</span>
              <span className="is-k">{s.label}</span>
            </div>
          ))}
        </div>
      </ReportHero>

      {x.findings.length > 0 && (
        <section className="v11-sec v11-warm sc-rbody">
          <div className="v11-wrap">
            {c.groups.map((g) => {
              const items = x.findings.filter((f) => f.severity === g.severity);
              if (!items.length) return null;
              return (
                <div key={g.severity} className="sc-group">
                  <div className="sc-group-head">
                    <Mark severity={toSeverity(g.severity)} />
                    <h2>{g.title}</h2>
                    <span>{g.note}</span>
                  </div>
                  {items.map((f, i) => <FindingCard key={`${f.title}-${i}`} f={f} />)}
                </div>
              );
            })}
          </div>
        </section>
      )}
      <ReportClosing home={home} />
    </Page>
  );
}

/** A check still running, or one that failed: the same hero, saying where it stands. */
export function SiteCheckStatusV11({ home, check }: { home: HomeV11Content; check: Exclude<Check, { status: 'finished' }> }) {
  const host = hostOf(check.site);
  const running = check.status === 'running';
  return (
    <Page home={home}>
      {running && <RefreshWhileRunning />}
      <ReportHero
        eyebrow={`${content.report.eyebrow} · ${host}`}
        headline={running ? `Checking ${host}.` : `The check of ${host} did not finish.`}
        ghost={running ? 'This takes about ten minutes.' : 'Check the address and run it again tomorrow.'}
        meta={running
          ? <span>We read up to {PAGE_LIMIT} pages, open every link and image on them, and draw each page on a laptop and a phone. We email you the report when it is done, so you can leave this page.</span>
          : <>
            <span>{check.reason}</span>
            <span className="sc-rbtns"><a href="/site-check#check-form" className="v11-btn is-ink"><span>Try again</span></a></span>
          </>}
      >
        {running && <div className="sc-progress" role="progressbar" aria-label="The check is running"><i /></div>}
      </ReportHero>
      <ReportClosing home={home} />
    </Page>
  );
}
