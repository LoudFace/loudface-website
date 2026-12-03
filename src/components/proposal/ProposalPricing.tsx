'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import {
  clampDiscountPct,
  computeTierPrice,
  formatCommitmentPrintSummary,
  formatPct,
  hasDynamicTier,
  normalizeCommitments,
  tierReprices,
  tierSortValue,
  totalDiscountPct,
  type ProposalCommitmentOption,
} from '@/lib/proposal-pricing';
import type { ProposalTier } from '@/sanity/lib/proposalsClient';

/**
 * The Investment section. Tiers that a term can reprice (one monthly USD
 * figure) sit in a row of plan cards; any other tier ("$30k-$50k", "Let's
 * talk") is a custom scope and gets a wide strip under them, so it never
 * competes with the plans the client can pick. A term picker and a pay-upfront
 * switch drive every price through the proposal price calculator
 * (`@/lib/proposal-pricing`), the same maths the print summary uses.
 */

export interface ProposalPricingProps {
  clientName: string;
  anchor?: string;
  tiers: ProposalTier[];
  commitments?: ProposalCommitmentOption[];
  upfrontDiscountPct?: number;
  note?: string;
  /** 'dark' for the cards dark close (default); 'light' for classic or light-band placement. */
  tone?: 'dark' | 'light';
}

const TONES = {
  dark: {
    anchor: 'text-white/70',
    note: 'text-white/70',
    print: 'text-white/75',
    track: 'bg-white/[0.07] ring-1 ring-white/10',
    pillOn: 'bg-white text-night',
    pillOff: 'text-white/70 hover:text-white',
    pctOn: 'text-primary-600',
    pctOff: 'text-white/45',
    focus: 'focus-visible:outline-white',
    switchLabel: 'text-white/80',
    switchOn: 'bg-primary-500',
    switchOff: 'bg-white/15',
    switchPct: 'text-white/45',
    card: 'bg-white/[0.04] text-white ring-1 ring-white/10',
    recommended: 'bg-primary-600 text-white shadow-[0_30px_60px_-30px_rgba(79,57,246,0.9)] ring-1 ring-white/20',
    struck: 'text-white/40',
    cadence: 'text-white/50',
    savings: 'bg-white/10 text-white/80',
    rule: 'border-white/10',
    ticks: 'text-white/65',
    check: 'bg-white/10 text-white/80',
    strip: 'bg-white/[0.025] text-white ring-1 ring-white/10',
  },
  light: {
    anchor: 'text-surface-700',
    note: 'text-surface-600',
    print: 'text-surface-700',
    track: 'bg-surface-100 ring-1 ring-surface-200',
    pillOn: 'bg-white text-surface-950 shadow-sm',
    pillOff: 'text-surface-600 hover:text-surface-950',
    pctOn: 'text-primary-600',
    pctOff: 'text-surface-500',
    focus: 'focus-visible:outline-primary-600',
    switchLabel: 'text-surface-700',
    switchOn: 'bg-primary-600',
    switchOff: 'bg-surface-300',
    switchPct: 'text-surface-500',
    card: 'bg-white text-surface-950 ring-1 ring-surface-200',
    recommended: 'bg-primary-600 text-white shadow-[0_24px_48px_-28px_rgba(79,57,246,0.7)]',
    struck: 'text-surface-500',
    cadence: 'text-surface-600',
    savings: 'bg-primary-50 text-primary-700',
    rule: 'border-surface-200',
    ticks: 'text-surface-600',
    check: 'bg-primary-50 text-primary-600',
    strip: 'bg-white text-surface-950 ring-1 ring-surface-200',
  },
} as const;

/** The recommended card is filled primary in both tones, so its parts read the same on either ground. */
const RECOMMENDED_PARTS = {
  struck: 'text-white/55',
  cadence: 'text-white/75',
  savings: 'bg-white/15 text-white',
  rule: 'border-white/20',
  ticks: 'text-white/90',
  check: 'bg-white text-primary-600',
};

const lines = (text?: string) =>
  (text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function Check({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`mt-[3px] flex h-4 w-4 flex-none items-center justify-center rounded-full ${className}`}>
      <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 8.5l3 3 7-7" />
      </svg>
    </span>
  );
}

function Inclusions({ items, check, className }: { items: string[]; check: string; className: string }) {
  return (
    <ul className={className}>
      {items.map((line) => (
        <li key={line} className="flex gap-2.5">
          <Check className={check} />
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );
}

function moveRadioIndex(e: KeyboardEvent<HTMLButtonElement>, current: number, count: number): number | null {
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') return (current + 1) % count;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') return (current - 1 + count) % count;
  if (e.key === 'Home') return 0;
  if (e.key === 'End') return count - 1;
  return null;
}

export function ProposalPricing({
  clientName,
  anchor,
  tiers,
  commitments: rawCommitments,
  upfrontDiscountPct,
  note,
  tone = 'dark',
}: ProposalPricingProps) {
  const light = tone === 'light';
  const c = TONES[tone];
  const commitments = normalizeCommitments(rawCommitments);
  const upfrontPct = clampDiscountPct(upfrontDiscountPct);
  const hasTerms = hasDynamicTier(tiers, commitments);
  const showCommitmentTabs = hasTerms && commitments.length > 1;
  const showBillingToggle = hasTerms && upfrontPct > 0;
  const showControls = showCommitmentTabs || showBillingToggle;

  const [termIndex, setTermIndex] = useState(0);
  const [upfront, setUpfront] = useState(false);
  const commitRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeIndex = hasTerms ? Math.min(termIndex, commitments.length - 1) : 0;
  const selectedTerm = hasTerms ? commitments[activeIndex] : undefined;
  const effectiveUpfrontDelta = selectedTerm
    ? clampDiscountPct(totalDiscountPct(selectedTerm.discountPct, true, upfrontPct) - clampDiscountPct(selectedTerm.discountPct))
    : 0;

  // A full price ladder (four or more tiers) is a price anchor, so it keeps the order it was written in.
  const ladder = tiers.length >= 4;
  const ordered = ladder
    ? tiers
    : [...tiers.filter((t) => t.recommended), ...tiers.filter((t) => !t.recommended).sort((a, b) => tierSortValue(a.price) - tierSortValue(b.price))];
  const computedTiers = ordered.map((t) => ({ tier: t, computed: computeTierPrice(t, selectedTerm, upfront, upfrontPct) }));
  // With no repricing tier there is nothing to set apart, so every tier is a card.
  const anyReprices = ordered.some(tierReprices);
  const plans = anyReprices ? computedTiers.filter(({ tier }) => tierReprices(tier)) : computedTiers;
  const strip = anyReprices ? computedTiers.filter(({ tier }) => !tierReprices(tier)) : [];
  const short = clientName.split(' ')[0];

  const cols =
    plans.length >= 4
      ? light
        ? 'sm:grid-cols-2'
        : 'sm:grid-cols-2 xl:grid-cols-4'
      : plans.length === 3
        ? 'lg:grid-cols-3'
        : plans.length === 2
          ? 'sm:grid-cols-2'
          : 'max-w-md';
  const priceSize = light ? 'text-[38px]' : 'text-[44px]';

  const liveAnnouncement =
    selectedTerm && showControls
      ? `Showing ${selectedTerm.label}, ${upfront ? 'paid upfront' : 'paid monthly'}: ${computedTiers
          .filter(({ computed }) => computed.dynamic)
          .map(({ tier, computed }) => [tier.name, computed.price, computed.cadence, computed.savingsLabel].filter(Boolean).join(' '))
          .join('; ')}.`
      : '';

  const onCommitKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = moveRadioIndex(e, i, commitments.length);
    if (next === null) return;
    e.preventDefault();
    setTermIndex(next);
    commitRefs.current[next]?.focus();
  };

  return (
    <>
      {anchor && <p className={`mt-3 max-w-[64ch] text-[15.5px] leading-relaxed ${c.anchor}`}>{anchor}</p>}

      {showControls && (
        <div data-print="hide" className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          {showCommitmentTabs && (
            <div role="radiogroup" aria-label="Commitment length" className={`flex w-full rounded-full p-1 sm:inline-flex sm:w-auto ${c.track}`}>
              {commitments.map((option, i) => {
                const on = i === activeIndex;
                const pct = totalDiscountPct(option.discountPct, upfront, upfrontPct);
                return (
                  <button
                    key={option._key}
                    ref={(el) => {
                      commitRefs.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    onClick={() => setTermIndex(i)}
                    onKeyDown={(e) => onCommitKeyDown(e, i)}
                    className={`flex-1 whitespace-nowrap rounded-full px-2 py-2 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:flex-none sm:px-4 sm:text-[14px] ${c.focus} ${on ? c.pillOn : c.pillOff}`}
                  >
                    {option.label}
                    {pct > 0 && (
                      <span className={`proposal-num ml-1 text-[12px] sm:ml-1.5 sm:text-[12.5px] ${on ? c.pctOn : c.pctOff}`}>
                        <span aria-hidden="true">−{formatPct(pct)}%</span>
                        <span className="sr-only">, save {formatPct(pct)} percent</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {showBillingToggle && (
            <button
              type="button"
              role="switch"
              aria-checked={upfront}
              onClick={() => setUpfront((v) => !v)}
              className={`inline-flex items-center gap-2.5 rounded-full text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-4 ${c.focus} ${c.switchLabel}`}
            >
              <span className={`flex h-6 w-10 flex-none items-center rounded-full p-1 transition-colors ${upfront ? `justify-end ${c.switchOn}` : c.switchOff}`}>
                <span className="h-4 w-4 rounded-full bg-white" />
              </span>
              Pay the term upfront
              {effectiveUpfrontDelta > 0 && (
                <span className={`proposal-num text-[12.5px] ${c.switchPct}`}>
                  <span aria-hidden="true">−{formatPct(effectiveUpfrontDelta)}%</span>
                  <span className="sr-only">, extra {formatPct(effectiveUpfrontDelta)} percent off</span>
                </span>
              )}
            </button>
          )}
        </div>
      )}

      {liveAnnouncement && (
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </p>
      )}

      <div className={`${showControls ? 'mt-6' : 'mt-8'} grid gap-4 ${cols}`}>
        {plans.map(({ tier: t, computed }) => {
          const rec = Boolean(t.recommended);
          const parts = rec ? RECOMMENDED_PARTS : c;
          const [scope, ...rest] = lines(t.description);
          return (
            <div
              key={t._key}
              data-proposal-card
              data-print-keep
              className={`flex min-w-0 flex-col rounded-[22px] p-6 sm:p-7 ${rec ? `order-first sm:order-none ${c.recommended}` : c.card}`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-[16px] font-semibold">{t.name}</span>
                {rec && <span className="rounded-full bg-white px-2.5 py-1 text-[11.5px] font-semibold text-primary-700">Right for {short}</span>}
              </div>
              <p className="mt-5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className={`proposal-num font-medium leading-none tracking-[-0.04em] ${priceSize}`}>{computed.price}</span>
                {computed.wasPrice && (
                  <s className={`proposal-num text-[18px] font-medium decoration-[1.5px] ${parts.struck}`}>
                    <span className="sr-only">Usually </span>
                    {computed.wasPrice}
                  </s>
                )}
              </p>
              {computed.cadence && <p className={`proposal-num mt-2 text-[13px] leading-snug ${parts.cadence}`}>{computed.cadence}</p>}
              {computed.savingsLabel && (
                <p className="mt-2.5">
                  <span className={`proposal-num inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${parts.savings}`}>
                    {computed.savingsLabel}
                  </span>
                </p>
              )}
              {scope && <p className={`mt-5 border-t pt-5 text-[15px] font-medium leading-snug ${parts.rule}`}>{scope}</p>}
              {rest.length > 0 && <Inclusions items={rest} check={parts.check} className={`mt-4 space-y-3 text-[14px] leading-snug ${parts.ticks}`} />}
            </div>
          );
        })}
      </div>

      {strip.map(({ tier: t, computed }) => {
        const [scope, ...rest] = lines(t.description);
        return (
          <div
            key={t._key}
            data-proposal-card
            data-print-keep
            className={`mt-4 grid gap-6 rounded-[22px] p-6 sm:p-7 md:grid-cols-[220px_1fr] md:gap-10 ${c.strip}`}
          >
            <div>
              <span className="text-[16px] font-semibold">{t.name}</span>
              <p className="proposal-num mt-4 text-[32px] font-medium leading-none tracking-[-0.03em]">{computed.price}</p>
              {computed.cadence && <p className={`mt-2 text-[13px] ${c.cadence}`}>{computed.cadence}</p>}
            </div>
            <div>
              {scope && <p className="text-[15px] font-medium leading-snug">{scope}</p>}
              {rest.length > 0 && (
                <Inclusions items={rest} check={c.check} className={`mt-4 grid gap-x-8 gap-y-3 text-[14px] leading-snug sm:grid-cols-2 ${c.ticks}`} />
              )}
            </div>
          </div>
        );
      })}

      {hasTerms && (
        <p data-print="show" className={`mt-4 hidden text-[13px] leading-relaxed ${c.print}`}>
          {formatCommitmentPrintSummary(commitments, upfrontPct, selectedTerm, upfront)}
        </p>
      )}
      {note && <p className={`mt-6 max-w-[68ch] text-[15px] leading-relaxed ${c.note}`}>{note}</p>}
    </>
  );
}
