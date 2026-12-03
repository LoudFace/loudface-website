import { TOP_CLIENT_LOGOS, logoAsset } from '@/data/client-logos';

/**
 * Legacy v3 ticker export kept in sync with `src/data/client-logos.ts` so v3
 * archive/preview components never drift from the live v11 roster.
 */
export type Logo = { src: string; alt: string; w: number; h: number };

export const LOGOS: Logo[] = TOP_CLIENT_LOGOS.filter(
  (l): l is typeof l & { logo: string } => l.logo !== null,
).map((l) => ({
  src: logoAsset(l.logo),
  alt: l.alt,
  w: l.w,
  h: l.h,
}));
