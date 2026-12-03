import { asset } from '@/lib/assets';

/**
 * Single source of truth for client logos across loudface.co and private proposals.
 *
 * All files live locally under `public/images/home-v11/logos/` (with newer roster assets
 * under `logos/roster/` to avoid colliding with 1-year cached paths).
 *
 * Tier 1 (`TOP_CLIENT_LOGOS`): 10 highlighted clients, each with a published case study
 * shown in the full-colour 2x5 website grid. Eight are pinned at full contrast in the
 * proposal hero (`pinnedProposal: true`); the other two lead the quiet proposal ticker.
 *
 * Tier 2 (`ROSTER_CLIENT_LOGOS`): 30 vetted clients shown in the quiet monochrome ticker
 * below Tier 1 on both the website and proposals (40 clients total).
 */

const LOGO_BASE = '/images/home-v11/';
// Static `/images/:path*` assets carry a 1-year Cache-Control header (`next.config.ts`);
// bump when replacing an existing logo file in place so browsers drop the old copy.
const LOGO_ASSET_REV = '2';

export const logoAsset = (relativePath: string): string =>
  `${asset(`${LOGO_BASE}${relativePath}`)}?v=${LOGO_ASSET_REV}`;

export interface TopClientLogo {
  readonly alt: string;
  readonly href: string;
  /** Relative to `public/images/home-v11/`. Null when LogoGrid renders icon + inline-editable label (Genie Teacher). */
  readonly logo: string | null;
  /** Artwork used on the dark electric-indigo proposal hero. */
  readonly darkLogo: string;
  /** True when CSS `brightness(0) invert(1)` turns dark ink white; false when `darkLogo` is already pre-rendered white. */
  readonly darkInvert: boolean;
  /** Optical box in the 2x5 website crosshair grid (px). */
  readonly w: number;
  readonly h: number;
  /** Optical box in the proposal hero pinned row (px), reserving aspect ratio before load. */
  readonly propW: number;
  readonly propH: number;
  readonly pinnedProposal: boolean;
}

export interface RosterClientLogo {
  readonly alt: string;
  /** Relative to `public/images/home-v11/`. */
  readonly lightLogo: string;
  readonly darkLogo: string;
  /** True when the light artwork is white-on-transparent and needs `brightness(0)` to read on white. */
  readonly lightInvert?: boolean;
  /** True when `brightness(0) invert(1)` turns the dark artwork white; false when already white. */
  readonly darkInvert: boolean;
  /** Optical box in the website ticker (px), computed from intrinsic artwork dimensions. */
  readonly w: number;
  readonly h: number;
}

export const TOP_CLIENT_LOGOS: readonly TopClientLogo[] = [
  {
    alt: 'Toku',
    href: '/case-studies/toku-ai-cited-pipeline',
    logo: 'logos/color-toku.png',
    darkLogo: 'logos/color-toku.png',
    darkInvert: true,
    w: 68,
    h: 22,
    propW: 62,
    propH: 20,
    pinnedProposal: true,
  },
  {
    alt: 'Transalis',
    href: '/case-studies/transalis-ai-visibility',
    logo: 'logos/roster/transalis.svg',
    darkLogo: 'logos/roster/transalis-white.svg',
    darkInvert: false,
    w: 108,
    h: 26,
    propW: 96,
    propH: 23,
    pinnedProposal: true,
  },
  {
    alt: 'Pond',
    href: '/case-studies/pond-ai',
    logo: 'logos/roster/pond.png',
    darkLogo: 'logos/pond-white.png',
    darkInvert: false,
    w: 94,
    h: 21,
    propW: 73,
    propH: 21,
    pinnedProposal: true,
  },
  {
    alt: 'Genie Teacher',
    href: '/case-studies/genie-teacher-organic-growth',
    logo: null,
    darkLogo: 'logos/genie-white.png',
    darkInvert: false,
    w: 24,
    h: 24,
    propW: 57,
    propH: 18,
    pinnedProposal: false,
  },
  {
    alt: 'Icypeas',
    href: '/case-studies/b2b-saas-brand-and-website-redesign-case-study',
    logo: 'logos/roster/icypeas.png',
    darkLogo: 'logos/roster/icypeas.png',
    darkInvert: true,
    w: 104,
    h: 22,
    propW: 87,
    propH: 18,
    pinnedProposal: false,
  },
  {
    alt: 'Montblanc',
    href: '/case-studies/montblanc',
    logo: 'logos/color-montblanc.png',
    darkLogo: 'logos/roster/montblanc-white.png',
    darkInvert: false,
    w: 115,
    h: 16,
    propW: 122,
    propH: 17,
    pinnedProposal: true,
  },
  {
    alt: 'Radisson Hotels Group',
    href: '/case-studies/radisson-hotels-group',
    logo: 'logos/color-radisson.png',
    darkLogo: 'logos/color-radisson.png',
    darkInvert: true,
    w: 91,
    h: 22,
    propW: 86,
    propH: 21,
    pinnedProposal: true,
  },
  {
    alt: 'Hoxhunt',
    href: '/case-studies/hoxhunt',
    logo: 'logos/color-hoxhunt.png',
    darkLogo: 'logos/color-hoxhunt.png',
    darkInvert: true,
    w: 95,
    h: 20,
    propW: 90,
    propH: 19,
    pinnedProposal: true,
  },
  {
    alt: 'LIQID',
    href: '/case-studies/liqid',
    logo: 'logos/color-liqid.png',
    darkLogo: 'logos/color-liqid.png',
    darkInvert: true,
    w: 67,
    h: 22,
    propW: 58,
    propH: 19,
    pinnedProposal: true,
  },
  {
    alt: 'Eraser',
    href: '/case-studies/eraser',
    logo: 'logos/color-eraser.png',
    darkLogo: 'logos/color-eraser.png',
    darkInvert: true,
    w: 109,
    h: 16,
    propW: 116,
    propH: 17,
    pinnedProposal: true,
  },
];

export const ROSTER_CLIENT_LOGOS: readonly RosterClientLogo[] = [
  { alt: 'Evite', lightLogo: 'logos/roster/evite.svg', darkLogo: 'logos/roster/evite.svg', darkInvert: true, w: 56, h: 21 },
  { alt: 'Ceipal', lightLogo: 'logos/color-ceipal.png', darkLogo: 'logos/color-ceipal.png', darkInvert: true, w: 64, h: 21 },
  { alt: 'Dimer Health', lightLogo: 'logos/color-dimer.png', darkLogo: 'logos/color-dimer.png', darkInvert: true, w: 64, h: 22 },
  { alt: 'Seamless AI', lightLogo: 'logos/roster/seamless-ai.png', darkLogo: 'logos/roster/seamless-ai.png', darkInvert: true, w: 89, h: 19 },
  { alt: 'Glass Imaging', lightLogo: 'logos/roster/glass-imaging-ink.svg', darkLogo: 'logos/roster/glass-imaging-white.svg', darkInvert: false, w: 85, h: 16 },
  { alt: 'SAVVI Financial', lightLogo: 'logos/roster/savvi-financial.png', darkLogo: 'logos/roster/savvi-financial.png', darkInvert: true, w: 50, h: 24 },
  { alt: 'Gradient', lightLogo: 'logos/roster/gradient.svg', darkLogo: 'logos/roster/gradient.svg', darkInvert: true, w: 76, h: 16 },
  { alt: 'Orcanos', lightLogo: 'logos/roster/orcanos.svg', darkLogo: 'logos/roster/orcanos.svg', darkInvert: true, w: 97, h: 14 },
  { alt: 'Realtime Media', lightLogo: 'logos/roster/realtime-media.svg', darkLogo: 'logos/roster/realtime-media.svg', darkInvert: true, w: 108, h: 20 },
  { alt: 'Bluefyn', lightLogo: 'logos/roster/bluefyn.svg', darkLogo: 'logos/roster/bluefyn.svg', darkInvert: true, w: 79, h: 18 },
  { alt: 'Viaduct', lightLogo: 'logos/roster/viaduct.png', darkLogo: 'logos/roster/viaduct.png', darkInvert: true, w: 91, h: 17 },
  { alt: 'Speckle', lightLogo: 'logos/roster/speckle.png', darkLogo: 'logos/roster/speckle.png', darkInvert: true, w: 62, h: 20 },
  { alt: 'Stock Donator', lightLogo: 'logos/roster/stock-donator.svg', darkLogo: 'logos/roster/stock-donator.svg', darkInvert: true, w: 122, h: 19 },
  { alt: 'Delshad Legal', lightLogo: 'logos/roster/delshad-legal.png', lightInvert: true, darkLogo: 'logos/roster/delshad-legal.png', darkInvert: false, w: 80, h: 24 },
  { alt: 'TradeMomentum', lightLogo: 'logos/roster/trademomentum.png', darkLogo: 'logos/roster/trademomentum.png', darkInvert: true, w: 77, h: 15 },
  { alt: 'Finnrick Analytics', lightLogo: 'logos/roster/finnrick.svg', darkLogo: 'logos/roster/finnrick.svg', darkInvert: true, w: 88, h: 15 },
  { alt: 'Reiterate', lightLogo: 'logos/roster/reiterate.png', darkLogo: 'logos/roster/reiterate.png', darkInvert: true, w: 128, h: 15 },
  { alt: 'Zeiierman', lightLogo: 'logos/roster/zeiierman.png', darkLogo: 'logos/roster/zeiierman.png', darkInvert: true, w: 87, h: 17 },
  { alt: 'CleanCloud', lightLogo: 'logos/roster/cleancloud.svg', darkLogo: 'logos/roster/cleancloud.svg', darkInvert: true, w: 128, h: 19 },
  { alt: 'Eight Strands Literacy', lightLogo: 'logos/roster/eight-strands-ink.svg', darkLogo: 'logos/roster/eight-strands-white.svg', darkInvert: false, w: 91, h: 24 },
  { alt: 'CodeOp', lightLogo: 'logos/roster/codeop.png', darkLogo: 'logos/roster/codeop.png', darkInvert: true, w: 78, h: 19 },
  { alt: 'Pencil Spaces', lightLogo: 'logos/roster/pencil-spaces.png', darkLogo: 'logos/roster/pencil-spaces.png', darkInvert: true, w: 103, h: 15 },
  { alt: 'Outbound Specialist', lightLogo: 'logos/color-outbound.png', darkLogo: 'logos/color-outbound.png', darkInvert: true, w: 55, h: 22 },
  { alt: 'Brandfirm', lightLogo: 'logos/brandfirm.png', darkLogo: 'logos/brandfirm.png', darkInvert: true, w: 88, h: 18 },
  { alt: 'Hayes Media', lightLogo: 'logos/hayes-media.png', darkLogo: 'logos/hayes-media.png', darkInvert: true, w: 46, h: 20 },
  { alt: 'Sendswift', lightLogo: 'logos/roster/sendswift.png', darkLogo: 'logos/roster/sendswift.png', darkInvert: true, w: 114, h: 16 },
  { alt: 'Ciela', lightLogo: 'logos/roster/ciela.png', darkLogo: 'logos/roster/ciela.png', darkInvert: true, w: 65, h: 20 },
  { alt: 'Institute of Medical Physics', lightLogo: 'logos/roster/imp.png', darkLogo: 'logos/roster/imp.png', darkInvert: true, w: 121, h: 20 },
  { alt: 'BlockHorizon', lightLogo: 'logos/roster/blockhorizon.png', darkLogo: 'logos/roster/blockhorizon.png', darkInvert: true, w: 52, h: 18 },
  { alt: 'LegacyRemembered', lightLogo: 'logos/roster/legacyremembered.png', darkLogo: 'logos/roster/legacyremembered.png', darkInvert: true, w: 64, h: 22 },
];

export interface ProposalTickerLogo {
  readonly alt: string;
  readonly darkLogo: string;
  readonly darkInvert: boolean;
  readonly w: number;
  readonly h: number;
}

const PROPOSAL_TICKER_SCALE = 0.84;
const PROPOSAL_TICKER_MIN_H = 14;
const PROPOSAL_TICKER_MAX_H = 19;

export const PROPOSAL_PINNED_LOGOS: readonly TopClientLogo[] = TOP_CLIENT_LOGOS.filter((l) => l.pinnedProposal);

export const PROPOSAL_TICKER_LOGOS: readonly ProposalTickerLogo[] = [
  ...TOP_CLIENT_LOGOS.filter((l) => !l.pinnedProposal).map((l) => ({
    alt: l.alt,
    darkLogo: l.darkLogo,
    darkInvert: l.darkInvert,
    w: l.propW,
    h: l.propH,
  })),
  ...ROSTER_CLIENT_LOGOS.map((l) => {
    const h = Math.max(PROPOSAL_TICKER_MIN_H, Math.min(PROPOSAL_TICKER_MAX_H, Math.round(l.h * PROPOSAL_TICKER_SCALE)));
    return {
      alt: l.alt,
      darkLogo: l.darkLogo,
      darkInvert: l.darkInvert,
      w: Math.round((l.w / l.h) * h),
      h,
    };
  }),
];
