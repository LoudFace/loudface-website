/**
 * Pure pricing math for proposal commitment and upfront-payment tabs.
 *
 * Kept separate from React components so screen controls, classic/cards
 * renderers, and print summaries share one calculation path.
 */

export interface ProposalCommitmentOption {
  _key: string;
  /** Short horizontal tab label, e.g. "3 months", "6 months", "12 months". */
  label: string;
  /** Term length in months (1-36), used to calculate totals and savings. */
  months: number;
  /** Percentage off the standard monthly rate for choosing this term (0 for standard). */
  discountPct?: number;
}

export interface PriceableTier {
  price?: string | null;
  wasPrice?: string | null;
  cadence?: string | null;
}

export interface ComputedTierPrice {
  price: string;
  wasPrice?: string;
  cadence?: string;
  savingsLabel?: string;
  dynamic: boolean;
}

const MAX_COMMITMENT_OPTIONS = 4;
const MAX_TERM_MONTHS = 36;
/** No plan is shown below $5,000 a month (house rule, Arnel, 8 Nov 2026); a plan priced under it keeps its own price. */
const MONTHLY_FLOOR_CENTS = 500_000;
const EXACT_USD = /^\$([1-9]\d{0,2}(?:,\d{3})*|[1-9]\d*)(?:\.(\d{2}))?$/;
const NON_USD_CURRENCY = /\b(?:CAD|AUD|NZD|SGD|HKD|TWD|EUR|GBP|KRW|JPY|CHF|SEK|NOK|DKK|MXN|CNY|RMB|INR|BRL|AED|ZAR|PLN)\b|[€£¥₩₹]/i;
const ONE_OFF_CADENCE =
  /\b(?:one[\s\u2010-\u2015-]*(?:off|time)|project|setup|flat\s+fee|total|custom|scoped|install?ments?|bi[\s\u2010-\u2015-]*monthly|semi[\s\u2010-\u2015-]*monthly|billed\s+(?:annually|yearly)|then\s+(?:US)?\$)/i;
const MONTHLY_LEAD = /^(?:per\s+month|a\s+month|monthly|\/\s*mo(?:nth)?)(?:\s+(?:USD))?(.*)$/i;
const CONFLICTING_TERM_NOTE = /^(?:[,·|]\s*)?(?:\([^)]*(?:\$|\b\d+[\s-]*(?:mo|month))[^)]*\)|\d+[\s-]*(?:month|mo)\b.*)$/i;

/**
 * Parses an exact single USD figure into integer cents (e.g. "$2,000" -> 200000,
 * "$19.50" -> 1950). Returns null for missing values, ranges ("$20k-$40k"),
 * text ("Custom"), non-USD strings, or zero/invalid amounts.
 */
export function parseExactUsdCents(value?: string | null): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || NON_USD_CURRENCY.test(trimmed)) return null;
  const match = trimmed.match(EXACT_USD);
  if (!match) return null;
  const dollars = Number(match[1].replace(/,/g, ''));
  const cents = match[2] ? Number(match[2]) : 0;
  if (!Number.isSafeInteger(dollars) || dollars <= 0) return null;
  return dollars * 100 + cents;
}

export function formatUsdCents(cents: number): string {
  const rounded = Math.round(cents);
  const whole = Math.floor(rounded / 100);
  const rem = rounded % 100;
  if (rem === 0) return `$${whole.toLocaleString('en-US')}`;
  return `$${whole.toLocaleString('en-US')}.${String(rem).padStart(2, '0')}`;
}

export function clampDiscountPct(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  const clamped = Math.min(95, value);
  return Math.round(clamped * 100) / 100;
}

export function formatPct(value: number): string {
  return String(clampDiscountPct(value));
}

export function totalDiscountPct(termDiscountPct?: number, upfront?: boolean, upfrontDiscountPct?: number): number {
  return clampDiscountPct(clampDiscountPct(termDiscountPct) + (upfront ? clampDiscountPct(upfrontDiscountPct) : 0));
}

/**
 * True only when the tier explicitly opens with a monthly USD cadence (e.g. "per month",
 * "/mo", "per month + ad spend"). Rejects blank cadences, bi-/semi-monthly, one-off
 * installment wording, and non-USD currency prefixes or suffixes.
 */
export function isMonthlyUsdCadence(cadence?: string | null): boolean {
  if (typeof cadence !== 'string') return false;
  const trimmed = cadence.trim();
  if (!trimmed) return false;
  if (NON_USD_CURRENCY.test(trimmed)) return false;
  if (ONE_OFF_CADENCE.test(trimmed)) return false;
  const match = trimmed.match(MONTHLY_LEAD);
  if (!match) return false;
  const rest = match[1].trim();
  return rest === '' || /^[,·|(+-]|^(?:plus|excl(?:uding)?|ex\.?|billed)\b/i.test(rest);
}

/** Filters malformed commitment entries and caps them to Studio's limits (1-36 months, max 4 options). */
export function normalizeCommitments(raw?: ProposalCommitmentOption[]): ProposalCommitmentOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (c): c is ProposalCommitmentOption =>
        Boolean(c && typeof c._key === 'string' && typeof c.label === 'string' && c.label.trim().length > 0) &&
        typeof c.months === 'number' &&
        Number.isInteger(c.months) &&
        c.months >= 1 &&
        c.months <= MAX_TERM_MONTHS,
    )
    .slice(0, MAX_COMMITMENT_OPTIONS);
}

/** True when a commitment term can reprice this tier: one exact USD figure billed monthly. */
export function tierReprices(tier: PriceableTier): boolean {
  return isMonthlyUsdCadence(tier.cadence) && parseExactUsdCents(tier.price) !== null;
}

/** True when at least one tier can actually reprice under the configured commitments. */
export function hasDynamicTier(tiers: PriceableTier[], rawCommitments?: ProposalCommitmentOption[]): boolean {
  if (normalizeCommitments(rawCommitments).length === 0) return false;
  return tiers.some(tierReprices);
}

/** Parses numeric rank for sorting tiers (handles both "$2,000.00" and "$10k-$20k"). */
export function tierSortValue(price?: string | null): number {
  if (typeof price !== 'string') return Infinity;
  const match = price.replace(/,/g, '').match(/(\d+(?:\.\d+)?)(?:([kKmM])(?![a-zA-Z]))?/);
  if (!match) return Infinity;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base <= 0) return Infinity;
  const unit = match[2]?.toLowerCase();
  return unit === 'k' ? base * 1_000 : unit === 'm' ? base * 1_000_000 : base;
}

function extractCadenceQualifier(cadence?: string): string {
  if (!cadence) return '';
  const match = cadence.trim().match(MONTHLY_LEAD);
  if (!match) return '';
  const rest = match[1].trim();
  if (!rest || CONFLICTING_TERM_NOTE.test(rest)) return '';
  const cleaned = rest.replace(/^[,·|]\s*/, '').trim();
  return cleaned ? ` · ${cleaned}` : '';
}

/**
 * Computes the displayed monthly price, struck-through anchor price, term
 * total cadence line, and savings badge for one tier under a selected
 * commitment term and payment schedule.
 */
export function computeTierPrice(
  tier: PriceableTier,
  term: ProposalCommitmentOption | undefined,
  upfront: boolean,
  upfrontDiscountPct?: number,
): ComputedTierPrice {
  const safePrice = typeof tier.price === 'string' ? tier.price : '';
  const safeWas = typeof tier.wasPrice === 'string' && tier.wasPrice.trim() ? tier.wasPrice : undefined;
  const safeCadence = typeof tier.cadence === 'string' && tier.cadence.trim() ? tier.cadence : undefined;

  if (!term || !Number.isInteger(term.months) || term.months < 1 || term.months > MAX_TERM_MONTHS) {
    return { price: safePrice, wasPrice: safeWas, cadence: safeCadence, dynamic: false };
  }

  if (!isMonthlyUsdCadence(safeCadence)) {
    return { price: safePrice, wasPrice: safeWas, cadence: safeCadence, dynamic: false };
  }

  const baseCents = parseExactUsdCents(safePrice);
  if (baseCents === null) {
    return { price: safePrice, wasPrice: safeWas, cadence: safeCadence, dynamic: false };
  }

  const months = term.months;
  const discount = totalDiscountPct(term.discountPct, upfront, upfrontDiscountPct);
  const discountedCents = Math.round((baseCents * (100 - discount)) / 100);
  const effectiveMonthlyCents = Math.max(discountedCents, Math.min(baseCents, MONTHLY_FLOOR_CENTS));
  // The floor cut the discount short, so the term's percentage no longer describes the saving.
  const floored = effectiveMonthlyCents > discountedCents;
  const standardTotalCents = baseCents * months;
  // Derive term total directly from the displayed monthly installment so monthly x months always matches total.
  const termTotalCents = effectiveMonthlyCents * months;
  const savingsCents = standardTotalCents - termTotalCents;

  const monthWord = months === 1 ? '1 month' : `${months} months`;
  const totalSummary = upfront
    ? `${formatUsdCents(termTotalCents)} upfront (${months} mo)`
    : `${formatUsdCents(termTotalCents)} over ${monthWord}`;

  const qualifier = extractCadenceQualifier(safeCadence);

  // Keep any pre-authored struck-through anchor (e.g. "$2,400" or "$4k") untouched when present,
  // and phrase the badge as an extra commitment discount so visible percentages never contradict it.
  const hasAuthoredAnchor = Boolean(safeWas);
  const computedWasPrice = discount > 0 && savingsCents > 0 ? safeWas ?? formatUsdCents(baseCents) : safeWas;
  const savingsLabel =
    discount > 0 && savingsCents > 0
      ? floored
        ? `Save ${formatUsdCents(savingsCents)}`
        : hasAuthoredAnchor
          ? `Save ${formatUsdCents(savingsCents)} (extra ${formatPct(discount)}% off)`
          : `Save ${formatUsdCents(savingsCents)} (${formatPct(discount)}% off)`
      : undefined;

  return {
    price: formatUsdCents(effectiveMonthlyCents),
    wasPrice: computedWasPrice,
    cadence: `per month · ${totalSummary}${qualifier}`,
    savingsLabel,
    dynamic: true,
  };
}

/** Concise one-line breakdown for Cmd+P PDF exports where interactive tabs are hidden. */
export function formatCommitmentPrintSummary(
  commitments: ProposalCommitmentOption[],
  upfrontDiscountPct?: number,
  activeTerm?: ProposalCommitmentOption,
  upfront?: boolean,
): string {
  const upfrontPct = clampDiscountPct(upfrontDiscountPct);
  const parts = commitments.map((c) => {
    const monthlyPct = clampDiscountPct(c.discountPct);
    const upTotal = totalDiscountPct(c.discountPct, true, upfrontPct);
    if (upfrontPct > 0 && upTotal > monthlyPct) {
      const monthlyText = monthlyPct > 0 ? `${formatPct(monthlyPct)}% off monthly` : 'standard monthly';
      return `${c.label} (${monthlyText}, ${formatPct(upTotal)}% off upfront)`;
    }
    return monthlyPct > 0 ? `${c.label} (${formatPct(monthlyPct)}% off)` : `${c.label} (standard)`;
  });
  const activeNote = activeTerm ? `Showing ${activeTerm.label}, ${upfront ? 'paid upfront' : 'paid monthly'}. ` : '';
  return `${activeNote}Commitment & payment options: ${parts.join(' · ')}.`;
}
