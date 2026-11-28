/**
 * Tracks the last pathname sent to Meta Pixel's PageView so Next.js App Router
 * SPA transitions fire PageView once per navigation without double-firing the
 * initial load already tracked when the Pixel boots.
 */
export interface MetaPageViewTracker {
  markInitial(pathname: string): void;
  trackNavigation(
    pathname: string,
    opts: { loaded: boolean; allowed: boolean; fbq?: (...args: unknown[]) => void },
  ): boolean;
}

export function createMetaPageViewTracker(): MetaPageViewTracker {
  let lastPath: string | null = null;
  return {
    markInitial(pathname: string) {
      lastPath = pathname;
    },
    trackNavigation(pathname, { loaded, allowed, fbq }) {
      if (!loaded || !allowed || typeof fbq !== 'function') return false;
      if (lastPath === pathname) return false;
      fbq('track', 'PageView');
      lastPath = pathname;
      return true;
    },
  };
}
