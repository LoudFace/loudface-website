import { PortableText, type PortableTextComponents } from '@portabletext/react';
import { ProposalStandingCharts } from './ProposalStandingCharts';
import type { PortableTextBlock } from '@portabletext/types';
import type { Proposal, ProposalBand, ProposalSection } from '@/sanity/lib/proposalsClient';
import { ProofRail, ProofSection, isProofSection } from './ProposalSocialProof';
import { ProposalCaseProof } from './ProposalCaseProof';
import { ProposalPricing } from './ProposalPricing';
import { hasDynamicTier } from '@/lib/proposal-pricing';
import { EngagementLoopPlate, PlateDefs } from './ProposalFigures';
import { ProposalLogoStrip } from './ProposalLogoStrip';
import { HowWeWorkRing } from './HowWeWorkRing';
import { AskAiBlock, ForecastBlock, GateBlock, MonthsBlock, StandingBlock, TracksBlock } from './ProposalBlocks';
import { columnFit, PROSE_COLUMN } from './cards-ui';

/**
 * The readable proposal. Server component, zero client JS — the only script on
 * an unlocked proposal is ProposalAnalytics.
 *
 * Design follows the report surface we already send clients: a dark stage for
 * the header, a light ground for the document, hairline tables, tabular
 * numbers, and no decoration that does not carry information. Every block
 * carries data-proposal-section so the analytics observer can see it, and
 * data-print-keep so it does not break across a page.
 */

const portableTextComponents: PortableTextComponents = {
  block: {
    normal: ({ children }) => <p className="text-[15.5px] leading-relaxed text-surface-700">{children}</p>,
    h3: ({ children }) => <h3>{children}</h3>,
  },
  list: {
    bullet: ({ children }) => <ul className="space-y-2 text-[15.5px] leading-relaxed text-surface-700">{children}</ul>,
  },
  marks: {
    link: ({ children, value }) => (
      <a
        href={value?.href}
        rel="noopener noreferrer"
        target={value?.href?.startsWith('http') ? '_blank' : undefined}
      >
        {children}
      </a>
    ),
  },
};

function Prose({ value, className = '' }: { value: PortableTextBlock[]; className?: string }) {
  return (
    <div className={`proposal-prose ${className}`.trim()}>
      <PortableText value={value} components={portableTextComponents} />
    </div>
  );
}

export function SectionHeading({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <h2
      className={`text-[22px] sm:text-[26px] font-medium tracking-[-0.03em] leading-tight ${
        dark ? 'text-white' : 'text-surface-950'
      }`}
    >
      {children}
    </h2>
  );
}

/* ── Blocks ───────────────────────────────────────────────────────────── */

function TableBlock({ section }: { section: Extract<ProposalSection, { _type: 'tableSection' }> }) {
  const columns = section.columns?.filter(Boolean) ?? [];
  const fit = columnFit(section);
  // Sentences in every column cannot be read sideways on a phone, so there each row stacks under its column names.
  const stack = fit.length > 1 && fit.every((f) => f === PROSE_COLUMN);
  return (
    <>
      <div
        data-proposal-card
        data-print-keep
        className="mt-5 overflow-x-auto rounded-xl border border-surface-200 bg-white shadow-[0_1px_2px_rgba(10,10,10,0.04)]"
      >
        <table className={`w-full border-collapse text-[14.5px] ${stack ? 'max-sm:block' : ''}`}>
          {columns.length > 0 && (
            <thead className={stack ? 'max-sm:hidden' : undefined}>
              <tr>
                {columns.map((column) => (
                  <th
                    key={column}
                    scope="col"
                    className="border-b border-surface-200 bg-surface-50 px-4 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.06em] text-surface-500"
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody className={stack ? 'max-sm:block' : undefined}>
            {section.rows?.map((row) => (
              <tr key={row._key} className={`border-b border-surface-200 last:border-b-0 ${stack ? 'max-sm:block max-sm:py-2' : ''}`}>
                {row.cells?.map((cell, index) => (
                  <td
                    key={index}
                    className={`px-4 py-3 align-top text-surface-700 ${stack ? 'max-sm:block max-sm:min-w-0 max-sm:py-1.5' : (fit[index] ?? '')} ${stack ? 'sm:min-w-[200px]' : ''} ${index === 0 ? 'font-medium text-surface-950' : ''}`}
                  >
                    {stack && index > 0 && columns[index] && <span className="block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-surface-500 sm:hidden">{columns[index]}</span>}
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {section.note && <p className="mt-3 text-[13.5px] text-surface-500">{section.note}</p>}
    </>
  );
}

function PricingBlock({
  section,
  clientName,
  dark = false,
}: {
  section: Extract<ProposalSection, { _type: 'pricingTiersSection' }>;
  clientName: string;
  dark?: boolean;
}) {
  if (hasDynamicTier(section.tiers ?? [], section.commitments)) {
    return (
      <ProposalPricing
        clientName={clientName}
        anchor={section.anchor}
        tiers={section.tiers ?? []}
        commitments={section.commitments}
        upfrontDiscountPct={section.upfrontDiscountPct}
        note={section.note}
        tone={dark ? 'dark' : 'light'}
      />
    );
  }
  return (
    <>
      {section.anchor && (
        <p className={`mt-3 max-w-[64ch] text-[15.5px] leading-relaxed ${dark ? 'text-white/70' : 'text-surface-700'}`}>
          {section.anchor}
        </p>
      )}
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {section.tiers?.map((tier) => (
          <div
            key={tier._key}
            data-proposal-card
            data-print-keep
            className={`rounded-xl border bg-white p-5 ${
              tier.recommended
                ? 'border-primary-600 shadow-[0_1px_2px_rgba(79,57,246,0.10),0_12px_28px_-16px_rgba(79,57,246,0.45)]'
                : 'border-surface-200'
            }`}
          >
            {/* Wraps rather than overflows: on a narrow print column the badge
                and the tier name will not fit on one line. */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span className="text-[13.5px] font-medium text-surface-950">{tier.name}</span>
              {tier.recommended && (
                <span className="rounded-full bg-primary-50 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-primary-700">
                  Recommended
                </span>
              )}
            </div>
            <p className="proposal-num mt-2 text-[26px] font-medium leading-none tracking-[-0.03em] text-surface-950">
              {tier.price}
            </p>
            {tier.cadence && <p className="mt-1 text-[12.5px] text-surface-500">{tier.cadence}</p>}
            {tier.description && (
              <p className="mt-3 text-[13.5px] leading-relaxed text-surface-600">{tier.description}</p>
            )}
          </div>
        ))}
      </div>
      {section.note && (
        <p className={`mt-4 max-w-[68ch] text-[15px] leading-relaxed ${dark ? 'text-white/70' : 'text-surface-700'}`}>
          {section.note}
        </p>
      )}
    </>
  );
}

function TimelineBlock({
  section,
}: {
  section: Extract<ProposalSection, { _type: 'timelineSection' }>;
}) {
  return (
    <>
      {section.intro && <p className="mt-3 text-[14px] text-surface-500">{section.intro}</p>}
      <ol className="mt-5 space-y-0 border-t border-surface-200">
        {section.items?.map((item) => (
          <li
            key={item._key}
            data-print-keep
            className="grid gap-1 border-b border-surface-200 py-4 last:border-b-0 last:pb-0 sm:grid-cols-[128px_1fr] sm:gap-6"
          >
            <span className="text-[13.5px] font-semibold uppercase tracking-[0.05em] text-surface-950">
              {item.label}
            </span>
            <p className="text-[15px] leading-relaxed text-surface-700">{item.body}</p>
          </li>
        ))}
      </ol>
    </>
  );
}

function EngagementLoopBlock({
  section,
  clientName,
}: {
  section: Extract<ProposalSection, { _type: 'timelineSection' }>;
  clientName: string;
}) {
  return (
    <>
      {section.intro && <p className="mt-3 max-w-[64ch] text-[15.5px] leading-relaxed text-surface-700">{section.intro}</p>}
      {section.gate?.body && (
        <div data-print-keep className="mt-5 border-l-2 border-primary-600 pl-4">
          <p className="max-w-[64ch] text-[15.5px] font-medium leading-relaxed text-surface-950">{section.gate.body}</p>
          {section.gate.items && section.gate.items.length > 0 && (
            <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-surface-600">
              {section.gate.items.join(' ')}
            </p>
          )}
        </div>
      )}
      <div className="mt-6">
        <EngagementLoopPlate clientName={clientName} gateLabel={section.gateLabel} />
      </div>
      {section.showWeek && (
        <p className="mt-5 text-[13.5px] leading-relaxed text-surface-600">
          <span className="font-medium text-surface-950">Cadence</span> · a short written update every
          other day, a review every Friday, a dashboard that refreshes each morning, and a call
          weekly, fortnightly or monthly — your call.
        </p>
      )}
    </>
  );
}

function BulletBlock({
  section,
  dark = false,
}: {
  section: Extract<ProposalSection, { _type: 'bulletListSection' }>;
  dark?: boolean;
}) {
  return (
    <>
      {section.intro && (
        <p className={`mt-3 max-w-[68ch] text-[15.5px] leading-relaxed ${dark ? 'text-white/70' : 'text-surface-700'}`}>
          {section.intro}
        </p>
      )}
      <ul className="mt-4 space-y-2.5">
        {section.items?.map((item) => (
          <li key={item._key} data-print-keep className="flex gap-3">
            <span
              aria-hidden
              className={`mt-[9px] h-[5px] w-[5px] flex-none rounded-full ${dark ? 'bg-primary-400' : 'bg-primary-600'}`}
            />
            <p className={`max-w-[66ch] text-[15.5px] leading-relaxed ${dark ? 'text-white/70' : 'text-surface-700'}`}>
              {item.lead && (
                <strong className={`font-semibold ${dark ? 'text-white' : 'text-surface-950'}`}>{item.lead} </strong>
              )}
              {item.text}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

export function SectionBody({
  section,
  clientName,
  dark = false,
}: {
  section: ProposalSection;
  clientName: string;
  dark?: boolean;
}) {
  switch (section._type) {
    case 'richTextSection':
      return <Prose value={section.body} className="mt-4" />;
    case 'tableSection':
      return <TableBlock section={section} />;
    case 'pricingTiersSection':
      return <PricingBlock section={section} clientName={clientName} dark={dark} />;
    case 'timelineSection':
      return section.variant === 'engagementLoop'
        ? <EngagementLoopBlock section={section} clientName={clientName} />
        : <TimelineBlock section={section} />;
    case 'bulletListSection':
      return <BulletBlock section={section} dark={dark} />;
    case 'askAiSection':
      return <AskAiBlock section={section} clientName={clientName} />;
    case 'standingSection':
      return <StandingBlock section={section} />;
    case 'chartsSection':
      return <ProposalStandingCharts section={section} />;
    case 'forecastSection':
      return <ForecastBlock section={section} />;
    case 'tracksSection':
      return <TracksBlock section={section} />;
    case 'gateSection':
      return <GateBlock section={section} />;
    case 'monthsSection':
      return <MonthsBlock section={section} />;
    default:
      return null;
  }
}

/* ── Document ─────────────────────────────────────────────────────────── */

export function ProposalDocument({
  proposal,
  clipsVariant = 'strip',
}: {
  proposal: Proposal;
  clipsVariant?: 'strip' | 'grid';
}) {
  const sections = proposal.sections ?? [];
  const rail = proposal.proofRail;
  const clips = (proposal.clipStrip?.clips ?? []).filter((clip) => clip.videoUrl || clip.posterUrl || clip.name);

  // A rail only earns the second column if it has something in it.
  const hasRail = Boolean(
    (rail?.platforms?.length ?? 0) > 0 || (rail?.quotes?.length ?? 0) > 0 || clips.length > 0
  );

  // The rail runs beside the light sections only. The first dark band is the
  // close, and a sticky rail of white cards scrolling over it looked broken.
  const firstDark = sections.findIndex(
    (section) => (section as { band?: ProposalBand }).band === 'dark'
  );
  const railEnd = firstDark === -1 ? sections.length : firstDark;

  // With a rail the page is wider, so the document column keeps roughly the
  // measure it has today and the rail sits in space the window already had.
  const page = hasRail ? 'mx-auto max-w-[1180px] px-5 sm:px-8' : 'mx-auto max-w-4xl px-5 sm:px-8';

  /**
   * Bands. Consecutive sections sharing a band are drawn on ONE band rather
   * than each becoming its own card. Only the close uses one now: the body
   * sits on a single ground, which is what stopped it reading as a stack of
   * panels (Arnel's pick, 2026-09-05).
   */
  const bandOf = (section: ProposalSection): ProposalBand => {
    const band = (section as { band?: ProposalBand }).band;
    return band === 'white' || band === 'tint' || band === 'dark' ? band : 'plain';
  };

  const bandClass: Record<Exclude<ProposalBand, 'plain'>, string> = {
    white: 'border-y border-surface-200 bg-white',
    tint: 'border-y border-primary-100 bg-primary-50',
    dark: 'bg-night text-white',
  };

  const renderOne = (
    section: ProposalSection,
    index: number,
    boxed: boolean,
    banded: boolean,
    dark = false
  ) => {
    if (section._type === 'caseProofSection') {
      return (
        <ProposalCaseProof
          key={section._key}
          heading={section.heading}
          intro={section.intro}
          slugs={section.slugs}
          chartsPerCase={section.chartsPerCase}
          index={index}
        />
      );
    }
    if (isProofSection(section)) {
      return <ProofSection key={section._key} section={section} index={index} boxed={boxed} />;
    }
    return (
      <section
        key={section._key}
        id={`section-${index + 1}`}
        data-proposal-section={section.heading || section._type}
        data-proposal-type={section._type}
        data-proposal-pricing={section._type === 'pricingTiersSection' ? '' : undefined}
        className={
          banded
            ? `border-b py-11 last:border-b-0 sm:py-14 ${dark ? 'border-white/12' : 'border-surface-950/[0.07]'}`
            : boxed
              ? 'border-b border-surface-200 py-11 last:border-b-0 sm:py-14'
              : 'mx-auto max-w-4xl border-b border-surface-200 px-5 py-9 last:border-b-0 sm:px-8 sm:py-11'
        }
      >
        {section.heading && <SectionHeading dark={dark}>{section.heading}</SectionHeading>}
        <SectionBody section={section} clientName={proposal.clientName} dark={dark} />
      </section>
    );
  };

  const renderSections = (boxed: boolean, from = 0, to = sections.length, reserveRail = true) => {
    const groups: { band: ProposalBand; items: { section: ProposalSection; index: number }[] }[] = [];
    sections.slice(from, to).forEach((section, offset) => {
      const index = from + offset;
      const band = bandOf(section);
      const last = groups[groups.length - 1];
      if (last && last.band === band && band !== 'plain') last.items.push({ section, index });
      else if (last && last.band === 'plain' && band === 'plain') last.items.push({ section, index });
      else groups.push({ band, items: [{ section, index }] });
    });

    return groups.map((group, groupIndex) => {
      if (group.band === 'plain') {
        return (
          <div key={`band-${groupIndex}`} className="contents">
            {group.items.map(({ section, index }) => renderOne(section, index, boxed, false))}
          </div>
        );
      }
      const dark = group.band === 'dark';
      const inner = group.items.map(({ section, index }) => renderOne(section, index, boxed, true, dark));
      if (boxed) {
        // Full bleed. The band is a section of the PAGE, not a card inside the
        // column, so it breaks out of the grid and runs edge to edge under the
        // sticky rail; the inner padding puts the text back in the column.
        return (
          <div
            key={`band-${groupIndex}`}
            data-proposal-band={group.band}
            data-print-keep
            className={`proposal-bleed ${bandClass[group.band]}`}
          >
            <div className={`mx-auto max-w-[1180px] py-3 ${reserveRail ? 'lg:pr-[384px]' : ''}`}>
              {inner}
            </div>
          </div>
        );
      }
      return (
        <div key={`band-${groupIndex}`} data-proposal-band={group.band} className={bandClass[group.band]}>
          <div className="mx-auto max-w-4xl px-5 py-4 sm:px-8">{inner}</div>
        </div>
      );
    });
  };

  return (
    <main className="pb-0">
      <PlateDefs />
      <header className="bg-night text-white">
        <div className={`${page} pt-12 pb-14 sm:pt-16`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/lf-logo.svg" alt="LoudFace" className="h-6 w-auto opacity-90" />
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_460px] lg:items-center lg:gap-12">
          <div className="min-w-0 max-w-[62ch]">
          <h1 className="mt-9 max-w-[20ch] text-[30px] font-medium leading-[1.08] tracking-[-0.035em] sm:text-[42px]">
            {proposal.title}
          </h1>
          {proposal.heroSummary && proposal.heroSummary.length > 0 && (
            <div className="proposal-lede mt-5 max-w-[62ch] text-[16.5px] leading-relaxed text-white/75 [&_a]:text-white [&_p+p]:mt-2.5 [&_strong]:font-semibold [&_strong]:text-white">
              <PortableText value={proposal.heroSummary} />
            </div>
          )}

          {proposal.priceLine && (
            <p
              data-proposal-pricing
              data-proposal-section="Price line"
              data-proposal-type="priceLine"
              className="proposal-num mt-5 text-[16.5px] font-medium leading-relaxed text-white"
            >
              {proposal.priceLine}
            </p>
          )}

          {proposal.heroQuote && (
            <figure className="mt-7 max-w-[60ch] border-l-2 border-white/40 pl-4">
              <blockquote className="text-[16px] leading-relaxed text-white/85">&ldquo;{proposal.heroQuote}&rdquo;</blockquote>
              {proposal.heroQuoteBy && <figcaption className="mt-2 text-[12.5px] text-white/55">{proposal.heroQuoteBy}</figcaption>}
            </figure>
          )}
          </div>

          {/* How LoudFace works, drawn once. Beside the title on a wide
              screen, after the quote on a phone. */}
          <div className="mt-10 max-w-[460px] lg:mt-0 lg:max-w-none">
            <HowWeWorkRing />
            <p className="mt-2 text-[12.5px] leading-relaxed text-white/55">
              Design and development are part of the retainer, never billed by the hour. Need a landing page? It is live the same day you ask.
            </p>
          </div>
          </div>

          <ProposalLogoStrip />

          <dl className="mt-7 flex flex-wrap gap-x-9 gap-y-3 text-[13px] text-white/55">
            {proposal.preparedFor && proposal.preparedFor.length > 0 && (
              <div>
                <dt className="inline">Prepared for </dt>
                <dd className="inline font-medium text-white">{proposal.preparedFor.join(', ')}</dd>
              </div>
            )}
          </dl>
        </div>
      </header>

      {hasRail ? (
        <div className={page}>
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_328px] lg:gap-14">
            <div className="min-w-0">{renderSections(true, 0, railEnd)}</div>
            {/* Sticky, so the ratings are still on screen at the price. */}
            <aside data-proposal-rail="aside" className="hidden lg:block">
              <div className="sticky top-8 mt-10">
                <ProofRail rail={rail} clips={clips} clipsVariant={clipsVariant} />
              </div>
            </aside>
          </div>
          {/* The close sits BELOW the grid, so the rail stops rather than
              riding white cards down over the dark band (Arnel, 2026-09-22).
              The band keeps the rail's width reserved so the copy stays in
              the same column as everything above it. */}
          {railEnd < sections.length && (
            <div className="min-w-0">{renderSections(true, railEnd, sections.length, false)}</div>
          )}
          {/* No column on a phone, and none on paper. Same content, in flow. */}
          <div data-proposal-rail="inline" className="border-t border-surface-200 py-9 lg:hidden">
            <ProofRail rail={rail} clips={clips} clipsVariant={clipsVariant} />
          </div>
        </div>
      ) : (
        <div>{renderSections(false)}</div>
      )}

      <footer className="border-t border-white/10 bg-night px-5 py-10 text-white/60 sm:px-8">
        <div className={`flex flex-wrap items-baseline justify-between gap-3 text-[13px] ${hasRail ? 'mx-auto max-w-[1180px]' : 'mx-auto max-w-4xl'}`}>
          <p>
            Prepared by LoudFace for {proposal.clientName}. Confidential. Please don&apos;t share it outside your team.
          </p>
          {proposal.contactEmail && (
            <a href={`mailto:${proposal.contactEmail}`} className="font-medium text-white">
              {proposal.contactEmail}
            </a>
          )}
        </div>
      </footer>
    </main>
  );
}
