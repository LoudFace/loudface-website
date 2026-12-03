import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDiscountPct,
  computeTierPrice,
  formatCommitmentPrintSummary,
  hasDynamicTier,
  isMonthlyUsdCadence,
  normalizeCommitments,
  parseExactUsdCents,
  tierSortValue,
  totalDiscountPct,
  type ProposalCommitmentOption,
} from '../proposal-pricing';

/* Synthetic fixture values only — never mirror real client pricing or discount schedules in git. */
const SAMPLE_TERMS: ProposalCommitmentOption[] = [
  { _key: 'k2', label: '2 months', months: 2, discountPct: 0 },
  { _key: 'k4', label: '4 months', months: 4, discountPct: 4 },
  { _key: 'k8', label: '8 months', months: 8, discountPct: 8 },
];

describe('parseExactUsdCents', () => {
  it('parses single USD prices with or without cents', () => {
    assert.equal(parseExactUsdCents('$2,000'), 200_000);
    assert.equal(parseExactUsdCents(' $4000 '), 400_000);
    assert.equal(parseExactUsdCents('$19.50'), 1_950);
  });

  it('ignores missing values, ranges, custom text, and non-USD currencies', () => {
    assert.equal(parseExactUsdCents(null), null);
    assert.equal(parseExactUsdCents(undefined), null);
    assert.equal(parseExactUsdCents('$20k-$40k'), null);
    assert.equal(parseExactUsdCents('$10k–$20k'), null);
    assert.equal(parseExactUsdCents('Custom'), null);
    assert.equal(parseExactUsdCents("Let's talk"), null);
    assert.equal(parseExactUsdCents('$0'), null);
    assert.equal(parseExactUsdCents('$2,000+'), null);
    assert.equal(parseExactUsdCents('CAD $2,000'), null);
    assert.equal(parseExactUsdCents('€2,000'), null);
  });
});

describe('isMonthlyUsdCadence', () => {
  it('accepts explicit monthly USD cadences and trailing qualifiers', () => {
    assert.equal(isMonthlyUsdCadence('per month'), true);
    assert.equal(isMonthlyUsdCadence('per month USD'), true);
    assert.equal(isMonthlyUsdCadence('per month + ad spend'), true);
    assert.equal(isMonthlyUsdCadence('per month plus VAT'), true);
    assert.equal(isMonthlyUsdCadence('per month, excluding VAT'), true);
    assert.equal(isMonthlyUsdCadence('/mo'), true);
  });

  it('rejects blank, bi-monthly, installment, one-off, custom, and non-USD cadences', () => {
    assert.equal(isMonthlyUsdCadence(undefined), false);
    assert.equal(isMonthlyUsdCadence(''), false);
    assert.equal(isMonthlyUsdCadence('bi-monthly'), false);
    assert.equal(isMonthlyUsdCadence('semi-monthly'), false);
    assert.equal(isMonthlyUsdCadence('payable in monthly installments'), false);
    assert.equal(isMonthlyUsdCadence('monthly (3 instalments)'), false);
    assert.equal(isMonthlyUsdCadence('per month, billed annually'), false);
    assert.equal(isMonthlyUsdCadence('per month, billed yearly'), false);
    assert.equal(isMonthlyUsdCadence('per month, then $1,500 from month 4'), false);
    assert.equal(isMonthlyUsdCadence('one-off'), false);
    assert.equal(isMonthlyUsdCadence('one\u2011time fee paid monthly'), false);
    assert.equal(isMonthlyUsdCadence('CNY per month'), false);
    assert.equal(isMonthlyUsdCadence('per month (TWD)'), false);
    assert.equal(isMonthlyUsdCadence('MXN per month'), false);
    assert.equal(isMonthlyUsdCadence('EUR / month'), false);
    assert.equal(isMonthlyUsdCadence('scoped with you'), false);
  });
});

describe('normalizeCommitments and hasDynamicTier', () => {
  it('drops invalid entries and caps options at 4 and months at 36', () => {
    const cleaned = normalizeCommitments([
      ...SAMPLE_TERMS,
      { _key: 'k12', label: '12 months', months: 12, discountPct: 12 },
      { _key: 'k16', label: '16 months', months: 16, discountPct: 14 },
      { _key: 'bad1', label: '   ', months: 3, discountPct: 0 },
      { _key: 'bad2', label: 'Broken', months: null as unknown as number, discountPct: 5 },
      { _key: 'bad3', label: 'TooLong', months: 37, discountPct: 5 },
      { _key: 'bad4', label: 'Frac', months: 2.5, discountPct: 5 },
    ]);
    assert.equal(cleaned.length, 4);
    assert.equal(cleaned[3]._key, 'k12');
  });

  it('returns false when no tier can dynamically reprice', () => {
    assert.equal(hasDynamicTier([{ price: '$4,000', cadence: 'one-off' }, { price: 'Custom', cadence: 'scoped' }], SAMPLE_TERMS), false);
    assert.equal(hasDynamicTier([{ price: '$2,000', cadence: 'per month' }], SAMPLE_TERMS), true);
  });
});

describe('tierSortValue', () => {
  it('sorts decimal USD, plain words, and shorthand k-suffix amounts in true numeric order', () => {
    assert.ok(tierSortValue('$500') < tierSortValue('$2,000.00'));
    assert.equal(tierSortValue('$2,000 kickoff'), 2_000);
    assert.equal(tierSortValue('$2,000USD'), 2_000);
    assert.equal(tierSortValue('$5,000 monthly'), 5_000);
    assert.ok(tierSortValue('$5,000 monthly') < tierSortValue('$10k-$20k'));
    assert.ok(tierSortValue('$10k-$20k') < tierSortValue('$25,000'));
    assert.equal(tierSortValue('Custom'), Infinity);
  });
});

describe('computeTierPrice', () => {
  // Above the $5,000 monthly floor, so every discount shows in full.
  const tier = { price: '$20,000', cadence: 'per month' };

  it('returns static tier unchanged when no term is configured or price is missing', () => {
    const out = computeTierPrice({ price: '$1,800', wasPrice: '$2,400', cadence: 'per month' }, undefined, false, 3);
    assert.deepEqual(out, {
      price: '$1,800',
      wasPrice: '$2,400',
      cadence: 'per month',
      dynamic: false,
    });

    const missing = computeTierPrice({ price: null, cadence: 'per month' }, SAMPLE_TERMS[0], false, 3);
    assert.equal(missing.dynamic, false);
    assert.equal(missing.price, '');
  });

  it('leaves range, custom, blank-cadence, one-off, and non-USD tiers untouched', () => {
    for (const staticTier of [
      { price: '$20k-$40k', cadence: 'per month · broad scope' },
      { price: 'Custom', cadence: 'scoped with you' },
      { price: '$4,000', cadence: undefined },
      { price: '$4,000', cadence: 'one-off setup' },
      { price: '$2,000', cadence: 'CNY per month' },
    ]) {
      const out = computeTierPrice(staticTier, SAMPLE_TERMS[2], true, 3);
      assert.equal(out.dynamic, false);
      assert.equal(out.price, staticTier.price);
      assert.equal(out.savingsLabel, undefined);
    }
  });

  it('computes standard monthly, upfront, and multi-month commitments accurately', () => {
    const base = computeTierPrice(tier, SAMPLE_TERMS[0], false, 3);
    assert.deepEqual(base, {
      price: '$20,000',
      wasPrice: undefined,
      cadence: 'per month · $40,000 over 2 months',
      savingsLabel: undefined,
      dynamic: true,
    });

    const upfrontShort = computeTierPrice(tier, SAMPLE_TERMS[0], true, 3);
    assert.deepEqual(upfrontShort, {
      price: '$19,400',
      wasPrice: '$20,000',
      cadence: 'per month · $38,800 upfront (2 mo)',
      savingsLabel: 'Save $1,200 (3% off)',
      dynamic: true,
    });

    const midUpfront = computeTierPrice(tier, SAMPLE_TERMS[1], true, 3);
    assert.deepEqual(midUpfront, {
      price: '$18,600',
      wasPrice: '$20,000',
      cadence: 'per month · $74,400 upfront (4 mo)',
      savingsLabel: 'Save $5,600 (7% off)',
      dynamic: true,
    });
  });

  it('keeps monthly x months strictly equal to displayed total even with odd cents', () => {
    const term3: ProposalCommitmentOption = { _key: 'k3', label: '3 months', months: 3, discountPct: 10 };
    const odd = computeTierPrice({ price: '$19,999.98', cadence: 'per month' }, term3, false, 0);
    assert.equal(odd.price, '$17,999.98');
    assert.equal(odd.cadence, 'per month · $53,999.94 over 3 months');
    assert.equal(odd.savingsLabel, 'Save $6,000 (10% off)');
  });

  it('keeps authored wasPrice anchor (including shorthand) and phrases badge as extra discount', () => {
    const anchored = computeTierPrice({ price: '$18,000', wasPrice: '$40k', cadence: 'per month' }, SAMPLE_TERMS[1], true, 3);
    assert.equal(anchored.wasPrice, '$40k');
    assert.equal(anchored.savingsLabel, 'Save $5,040 (extra 7% off)');
  });

  it('preserves trailing qualifiers like + ad spend, plus VAT, or excluding VAT', () => {
    assert.equal(
      computeTierPrice({ price: '$20,000', cadence: 'per month + ad spend' }, SAMPLE_TERMS[2], false, 3).cadence,
      'per month · $147,200 over 8 months · + ad spend',
    );
    assert.equal(
      computeTierPrice({ price: '$20,000', cadence: 'per month, excluding VAT' }, SAMPLE_TERMS[2], false, 3).cadence,
      'per month · $147,200 over 8 months · excluding VAT',
    );
    assert.equal(
      computeTierPrice({ price: '$20,000', cadence: 'per month (excluding VAT)' }, SAMPLE_TERMS[2], false, 3).cadence,
      'per month · $147,200 over 8 months · (excluding VAT)',
    );
    assert.equal(
      computeTierPrice({ price: '$20,000', cadence: 'per month (12-month minimum)' }, SAMPLE_TERMS[2], false, 3).cadence,
      'per month · $147,200 over 8 months',
    );
    assert.equal(
      computeTierPrice({ price: '$20,000', cadence: 'per month, 2-month minimum' }, SAMPLE_TERMS[2], false, 3).cadence,
      'per month · $147,200 over 8 months',
    );
  });

  describe('$5,000 monthly floor', () => {
    const floorTerms: ProposalCommitmentOption[] = [
      { _key: 'f3', label: '3 months', months: 3, discountPct: 5 },
      { _key: 'f6', label: '6 months', months: 6, discountPct: 10 },
      { _key: 'f12', label: '12 months', months: 12, discountPct: 12 },
    ];
    const twelve = floorTerms[2];
    const termTotal = (months: number) => `$${(5000 * months).toLocaleString('en-US')}`;

    it('keeps a $5,000 plan at $5,000 with no saving under every term and payment choice', () => {
      for (const term of floorTerms) {
        for (const upfront of [false, true]) {
          const out = computeTierPrice({ price: '$5,000', cadence: 'per month' }, term, upfront, 8);
          assert.equal(out.price, '$5,000');
          assert.equal(out.wasPrice, undefined);
          assert.equal(out.savingsLabel, undefined);
          assert.equal(
            out.cadence,
            upfront
              ? `per month · ${termTotal(term.months)} upfront (${term.months} mo)`
              : `per month · ${termTotal(term.months)} over ${term.months} months`,
          );
        }
      }
    });

    it('keeps an authored anchor on a plan the floor holds at its price', () => {
      const out = computeTierPrice({ price: '$5,000', wasPrice: '$6,000', cadence: 'per month' }, twelve, true, 8);
      assert.equal(out.price, '$5,000');
      assert.equal(out.wasPrice, '$6,000');
      assert.equal(out.savingsLabel, undefined);
    });

    it('applies the full discount to plans that stay above the floor', () => {
      const launch = computeTierPrice({ price: '$9,000', cadence: 'per month' }, twelve, true, 8);
      assert.equal(launch.price, '$7,200');
      assert.equal(launch.wasPrice, '$9,000');
      assert.equal(launch.cadence, 'per month · $86,400 upfront (12 mo)');
      assert.equal(launch.savingsLabel, 'Save $21,600 (20% off)');

      const scale = computeTierPrice({ price: '$15,000', cadence: 'per month' }, twelve, true, 8);
      assert.equal(scale.price, '$12,000');
      assert.equal(scale.cadence, 'per month · $144,000 upfront (12 mo)');
    });

    it('stops a discount at $5,000 and states the saving without the term percentage', () => {
      const twenty: ProposalCommitmentOption = { _key: 'f20', label: '6 months', months: 6, discountPct: 20 };
      const out = computeTierPrice({ price: '$5,500', cadence: 'per month' }, twenty, false, 0);
      assert.equal(out.price, '$5,000');
      assert.equal(out.wasPrice, '$5,500');
      assert.equal(out.cadence, 'per month · $30,000 over 6 months');
      assert.equal(out.savingsLabel, 'Save $3,000');
    });
  });

  it('clamps discount percentages safely', () => {
    assert.equal(clampDiscountPct(-5), 0);
    assert.equal(totalDiscountPct(80, true, 50), 95);
  });
});

describe('formatCommitmentPrintSummary', () => {
  it('names the active view and lists all commitment and upfront terms', () => {
    assert.equal(
      formatCommitmentPrintSummary(SAMPLE_TERMS, 3, SAMPLE_TERMS[1], true),
      'Showing 4 months, paid upfront. Commitment & payment options: 2 months (standard monthly, 3% off upfront) · 4 months (4% off monthly, 7% off upfront) · 8 months (8% off monthly, 11% off upfront).',
    );
  });
});
