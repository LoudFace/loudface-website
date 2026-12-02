'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import {
  clampDiscountPct,
  computeTierPrice,
  formatCommitmentPrintSummary,
  formatPct,
  hasDynamicTier,
  normalizeCommitments,
  tierSortValue,
  totalDiscountPct,
  type ProposalCommitmentOption,
} from '@/lib/proposal-pricing';
import type { ProposalTier } from '@/sanity/lib/proposalsClient';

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

/** One line reads as a sentence; several lines (one per row in Studio) read as a list of what the tier includes. */
function TierDescription({ text, recommended, light }: { text: string; recommended: boolean; light: boolean }) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const tone = light ? 'text-surface-600' : recommended ? 'text-white/90' : 'text-white/60';
  if (lines.length === 1) return <p className={`mt-4 text-[14px] leading-relaxed ${tone}`}>{lines[0]}</p>;
  const rule = light ? 'border-surface-200' : recommended ? 'border-white/20' : 'border-white/10';
  return (
    <ul className={`mt-4 space-y-2 text-[13.5px] leading-snug ${tone}`}>
      {lines.map((line) => (
        <li key={line} className={`border-t pt-2 first:border-t-0 first:pt-0 ${rule}`}>
          {line}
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
  const commitments = normalizeCommitments(rawCommitments);
  const upfrontPct = clampDiscountPct(upfrontDiscountPct);
  const hasTerms = hasDynamicTier(tiers, commitments);
  const showCommitmentTabs = hasTerms && commitments.length > 1;

  const [termIndex, setTermIndex] = useState(0);
  const [upfront, setUpfront] = useState(false);
  const commitRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const billingRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeIndex = hasTerms ? Math.min(termIndex, commitments.length - 1) : 0;
  const selectedTerm = hasTerms ? commitments[activeIndex] : undefined;
  const effectiveUpfrontDelta = selectedTerm
    ? clampDiscountPct(totalDiscountPct(selectedTerm.discountPct, true, upfrontPct) - clampDiscountPct(selectedTerm.discountPct))
    : 0;
  const showBillingToggle = hasTerms && upfrontPct > 0;

  // A full price ladder (four or more tiers) is a price anchor, so it keeps the order it was written in.
  const ladder = tiers.length >= 4;
  const ordered = ladder
    ? tiers
    : [...tiers.filter((t) => t.recommended), ...tiers.filter((t) => !t.recommended).sort((a, b) => tierSortValue(a.price) - tierSortValue(b.price))];
  const short = clientName.split(' ')[0];

  const computedTiers = ordered.map((t) => ({
    tier: t,
    computed: computeTierPrice(t, selectedTerm, upfront, upfrontPct),
  }));

  const liveAnnouncement =
    selectedTerm && (showCommitmentTabs || showBillingToggle)
      ? `Showing ${selectedTerm.label}, ${upfront ? 'paid upfront' : 'paid monthly'}: ${computedTiers
          .filter(({ computed }) => computed.dynamic)
          .map(({ tier, computed }) =>
            [tier.name, computed.price, computed.cadence, computed.savingsLabel].filter(Boolean).join(' '),
          )
          .join('; ')}.`
      : '';

  const shellStyle = light
    ? 'rounded-xl border border-surface-200 bg-surface-100/80 p-1'
    : 'rounded-xl border border-white/12 bg-white/[0.06] p-1';
  const commitLayout =
    commitments.length === 2 || commitments.length === 4
      ? 'grid w-full grid-cols-2 gap-1 sm:inline-flex sm:w-auto sm:items-center'
      : commitments.length === 3
        ? 'grid w-full grid-cols-3 gap-1 sm:inline-flex sm:w-auto sm:items-center'
        : 'flex w-full flex-wrap items-center gap-1 sm:inline-flex sm:w-auto';
  const billingLayout = 'grid w-full grid-cols-2 gap-1 sm:inline-flex sm:w-auto sm:items-center';

  const segBase =
    'inline-flex min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 break-words rounded-lg px-2 py-2 text-center text-[12px] leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:flex-row sm:gap-1.5 sm:whitespace-nowrap sm:px-3.5 sm:text-[13.5px] sm:leading-none';
  const segFocus = light ? 'focus-visible:outline-primary-600' : 'focus-visible:outline-white';
  const segActive = light
    ? 'bg-primary-600 font-semibold text-white shadow-sm'
    : 'bg-white font-semibold text-surface-950 shadow-[0_2px_8px_rgba(0,0,0,0.22)]';
  const segIdle = light
    ? 'font-medium text-surface-700 hover:bg-white/70 hover:text-surface-950'
    : 'font-medium text-white/75 hover:bg-white/[0.06] hover:text-white';
  const badgeActive = light
    ? 'proposal-num rounded-md bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-primary-700 sm:text-[11px]'
    : 'proposal-num rounded-md bg-primary-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary-700 sm:text-[11px]';
  const badgeIdle = light
    ? 'proposal-num rounded-md bg-primary-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary-700 sm:text-[11px]'
    : 'proposal-num rounded-md bg-primary-500/25 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary-200 sm:text-[11px]';

  // Keep legacy dark-band proposals without interactive terms identical to prior typography.
  const compactLadder = hasTerms && ladder;
  const gridCols = ladder
    ? light
      ? 'sm:grid-cols-2'
      : 'sm:grid-cols-2 xl:grid-cols-4'
    : 'lg:grid-cols-[1.35fr_1fr_1fr]';

  const onCommitKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = moveRadioIndex(e, i, commitments.length);
    if (next === null) return;
    e.preventDefault();
    setTermIndex(next);
    commitRefs.current[next]?.focus();
  };

  const onBillingKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = moveRadioIndex(e, i, 2);
    if (next === null) return;
    e.preventDefault();
    setUpfront(next === 1);
    billingRefs.current[next]?.focus();
  };

  return (
    <>
      {anchor && (
        <p className={`mt-3 max-w-[64ch] text-[15.5px] leading-relaxed ${light ? 'text-surface-700' : 'text-white/70'}`}>
          {anchor}
        </p>
      )}

      {(showCommitmentTabs || showBillingToggle) && (
        <div data-print="hide" className="mt-7 flex flex-wrap items-center gap-3">
          {showCommitmentTabs && (
            <div role="radiogroup" aria-label="Commitment length" className={`${shellStyle} ${commitLayout}`}>
              {commitments.map((option, i) => {
                const active = i === activeIndex;
                const pct = totalDiscountPct(option.discountPct, upfront, upfrontPct);
                return (
                  <button
                    key={option._key}
                    ref={(el) => {
                      commitRefs.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setTermIndex(i)}
                    onKeyDown={(e) => onCommitKeyDown(e, i)}
                    className={`${segBase} ${segFocus} ${active ? segActive : segIdle}`}
                  >
                    <span>{option.label}</span>
                    {pct > 0 && (
                      <span className={active ? badgeActive : badgeIdle}>
                        <span aria-hidden="true">-{formatPct(pct)}%</span>
                        <span className="sr-only">, save {formatPct(pct)} percent</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {showBillingToggle && (
            <div role="radiogroup" aria-label="Payment schedule" className={`${shellStyle} ${billingLayout}`}>
              <button
                ref={(el) => {
                  billingRefs.current[0] = el;
                }}
                type="button"
                role="radio"
                aria-checked={!upfront}
                tabIndex={!upfront ? 0 : -1}
                onClick={() => setUpfront(false)}
                onKeyDown={(e) => onBillingKeyDown(e, 0)}
                className={`${segBase} ${segFocus} ${!upfront ? segActive : segIdle}`}
              >
                Paid monthly
              </button>
              <button
                ref={(el) => {
                  billingRefs.current[1] = el;
                }}
                type="button"
                role="radio"
                aria-checked={upfront}
                tabIndex={upfront ? 0 : -1}
                onClick={() => setUpfront(true)}
                onKeyDown={(e) => onBillingKeyDown(e, 1)}
                className={`${segBase} ${segFocus} ${upfront ? segActive : segIdle}`}
              >
                <span>Paid upfront</span>
                {effectiveUpfrontDelta > 0 && (
                  <span className={upfront ? badgeActive : badgeIdle}>
                    <span aria-hidden="true">-{formatPct(effectiveUpfrontDelta)}%</span>
                    <span className="sr-only">, extra {formatPct(effectiveUpfrontDelta)} percent off</span>
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {liveAnnouncement && (
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </p>
      )}

      <div className={`${showCommitmentTabs || showBillingToggle ? 'mt-5' : 'mt-7'} grid gap-3 ${gridCols}`}>
        {computedTiers.map(({ tier: t, computed }) => {
          const cardClass = light
            ? t.recommended
              ? 'min-w-0 rounded-2xl border border-primary-600 bg-white p-6 text-surface-950 shadow-[0_1px_2px_rgba(79,57,246,0.10),0_12px_28px_-16px_rgba(79,57,246,0.45)]'
              : 'min-w-0 rounded-2xl border border-surface-200 bg-white p-6 text-surface-950'
            : t.recommended
              ? 'min-w-0 rounded-2xl bg-primary-600 p-6 text-white shadow-[0_24px_48px_-24px_rgba(79,57,246,0.8)]'
              : 'min-w-0 rounded-2xl border border-white/12 bg-white/[0.05] p-6 text-white';

          const priceSize = t.recommended
            ? compactLadder
              ? 'text-[38px]'
              : 'text-[48px]'
            : compactLadder
              ? 'text-[28px]'
              : 'text-[30px]';
          const priceTone = light ? 'text-surface-950' : t.recommended ? 'text-white' : 'text-white/85';
          const wasSize = t.recommended
            ? compactLadder
              ? 'text-[20px]'
              : 'text-[24px]'
            : compactLadder
              ? 'text-[16px]'
              : 'text-[18px]';
          const wasTone = light
            ? 'text-surface-600'
            : t.recommended
              ? 'text-white/80'
              : 'text-white/65';
          const cadenceClass = light
            ? 'text-surface-600'
            : t.recommended
              ? hasTerms
                ? 'text-white/80'
                : 'text-white/75'
              : hasTerms
                ? 'text-white/55'
                : 'text-white/50';
          const savingsClass = light
            ? 'bg-primary-50 text-primary-700'
            : t.recommended
              ? 'bg-white/15 text-white'
              : 'bg-primary-500/20 text-primary-200';

          return (
            <div key={t._key} data-proposal-card data-print-keep className={cardClass}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-medium">{t.name}</span>
                {t.recommended && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      light ? 'bg-primary-50 text-primary-700' : 'bg-white text-primary-700'
                    }`}
                  >
                    Right for {short}
                  </span>
                )}
              </div>
              <p className={`mt-4 flex flex-wrap items-baseline ${hasTerms ? 'gap-x-2.5 gap-y-1' : 'gap-x-3'}`}>
                <span className={`proposal-num font-medium leading-none tracking-[-0.04em] ${priceSize} ${priceTone}`}>
                  {computed.price}
                </span>
                {computed.wasPrice && (
                  <s className={`proposal-num font-medium leading-none tracking-[-0.02em] decoration-2 ${wasSize} ${wasTone}`}>
                    <span className="sr-only">Usually </span>
                    {computed.wasPrice}
                  </s>
                )}
              </p>
              {computed.cadence && (
                <p className={`${hasTerms ? 'proposal-num mt-1.5 leading-snug' : 'mt-1'} text-[13px] ${cadenceClass}`}>
                  {computed.cadence}
                </p>
              )}
              {computed.savingsLabel && (
                <p className="mt-2.5">
                  <span className={`proposal-num inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${savingsClass}`}>
                    {computed.savingsLabel}
                  </span>
                </p>
              )}
              {t.description && <TierDescription text={t.description} recommended={!!t.recommended} light={light} />}
            </div>
          );
        })}
      </div>

      {hasTerms && (
        <p data-print="show" className={`mt-4 hidden text-[13px] leading-relaxed ${light ? 'text-surface-700' : 'text-white/75'}`}>
          {formatCommitmentPrintSummary(commitments, upfrontPct, selectedTerm, upfront)}
        </p>
      )}
      {note && (
        <p className={`mt-5 max-w-[68ch] text-[15px] leading-relaxed ${light ? 'text-surface-600' : 'text-white/70'}`}>
          {note}
        </p>
      )}
    </>
  );
}
