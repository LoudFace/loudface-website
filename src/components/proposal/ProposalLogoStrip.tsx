import {
  PROPOSAL_PINNED_LOGOS,
  PROPOSAL_TICKER_LOGOS,
  logoAsset,
} from '@/data/client-logos';

/**
 * Two-tier client logo proof inside the dark proposal hero, backed by
 * `src/data/client-logos.ts` (shared with the public website's `LogoGrid`):
 *  1. Pinned Top 8 anchors at high white contrast, always visible on load and
 *     in print/PDF exports without waiting for scroll.
 *  2. Quiet continuous ticker directly underneath carrying the remaining
 *     vetted client roster (rendered twice for a seamless -50% CSS loop).
 */
export function ProposalLogoStrip() {
  const renderTickerSet = (dup: boolean) =>
    PROPOSAL_TICKER_LOGOS.map((logo) => (
      <span
        key={dup ? `${logo.alt}-dup` : logo.alt}
        className={`proposal-quiet-logo${logo.darkInvert ? ' is-inv' : ''}`}
        aria-hidden={dup || undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- mixed local SVGs and PNGs with reserved aspect dimensions */}
        <img
          src={logoAsset(logo.darkLogo)}
          alt={dup ? '' : logo.alt}
          width={logo.w}
          height={logo.h}
          decoding="async"
          fetchPriority="low"
          style={{ width: logo.w, height: logo.h }}
        />
      </span>
    ));

  return (
    <section className="proposal-logos" aria-label="Clients we have grown">
      <p className="proposal-logos-lead">Trusted by 50+ B2B, enterprise and AI-search teams</p>
      <div className="proposal-logos-pinned">
        {PROPOSAL_PINNED_LOGOS.map((logo) => (
          <span
            key={logo.alt}
            className={`proposal-pinned-logo${logo.darkInvert ? ' is-inv' : ' is-white-art'}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- eager hero logos with reserved aspect dimensions */}
            <img
              src={logoAsset(logo.darkLogo)}
              alt={logo.alt}
              width={logo.propW}
              height={logo.propH}
              style={{ width: logo.propW, height: logo.propH }}
            />
          </span>
        ))}
      </div>
      <div className="proposal-logos-sub">
        <span className="proposal-logos-sub-label">And 30+ more clients</span>
        <div
          className="proposal-marq"
          tabIndex={0}
          role="region"
          aria-label="Additional clients we have grown — scrolls automatically, pauses on hover or focus"
        >
          <div className="proposal-marq-track">
            {renderTickerSet(false)}
            {renderTickerSet(true)}
          </div>
        </div>
      </div>
    </section>
  );
}
