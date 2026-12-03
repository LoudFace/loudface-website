import Link from 'next/link';
import type { HomeV11Content } from '@/lib/content-utils';
import { ROSTER_CLIENT_LOGOS, TOP_CLIENT_LOGOS, logoAsset } from '@/data/client-logos';
import { ArrowUpRight, img } from './ui';

/**
 * Two-tier client logo band backed by `src/data/client-logos.ts`:
 *  1. Ten highlighted client logos in a 2x5 hairline crosshair grid, each in full brand
 *     colour and linked to its live case study.
 *  2. A quiet monochrome ticker row directly underneath carrying the remaining vetted
 *     client roster so the "50+ TEAMS" claim is backed visually without crowding Tier 1.
 */
/** Also read by the Industries menu (NavV11.tsx), which shows six of them at these sizes. */
export const CLIENT_LOGOS = TOP_CLIENT_LOGOS;

const ROSTER_NAMES = ROSTER_CLIENT_LOGOS.map((l) => l.alt).join(', ');

export function LogoGrid({ c }: { c: HomeV11Content['logos'] }) {
  const renderTickerSet = (dup: boolean) =>
    ROSTER_CLIENT_LOGOS.map((l) => (
      <span
        key={dup ? `${l.alt}-dup` : l.alt}
        className={`v11-logos-marq-item${l.lightInvert ? ' is-invert' : ''}`}
        aria-hidden={dup || undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- mixed local SVGs and PNGs with exact reserved dimensions */}
        <img
          src={logoAsset(l.lightLogo)}
          alt={dup ? '' : l.alt}
          width={l.w}
          height={l.h}
          decoding="async"
          fetchPriority="low"
          style={{ width: l.w, height: l.h }}
        />
      </span>
    ));

  return (
    <section className="v11-logos">
      <div className="v11-wrap v11-logos-inner">
        <div className="v11-logos-label">
          <h2 className="v11-logos-kicker">{c.label}</h2>
          <div className="v11-logos-count">{c.count}</div>
          <p>{c.body}</p>
        </div>
        <div className="v11-logos-grid">
          {TOP_CLIENT_LOGOS.map((l) => (
            <Link key={l.href} href={l.href} className="v11-logo-cell" aria-label={`${l.alt} case study`}>
              <span className="v11-logo-tag" aria-hidden="true"><span>{c.tag}</span><ArrowUpRight /></span>
              {l.logo ? (
                // eslint-disable-next-line @next/next/no-img-element -- local SVGs and pre-sized PNGs at optical box
                <img src={logoAsset(l.logo)} alt="" loading="lazy" width={l.w} height={l.h} style={{ width: l.w, height: l.h, objectFit: 'contain' }} />
              ) : (
                <span className="v11-logo-genie">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local small brand icon beside inline-editable text */}
                  <img src={img('logos/genie-icon.png')} alt="" loading="lazy" width={24} height={24} className="v11-case-icon" />
                  <span>{c.genie}</span>
                </span>
              )}
            </Link>
          ))}
          <div className="v11-logos-lines" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => <span key={`v${i}`} className="is-v" style={{ left: `${i * 20}%` }} />)}
            {['0%', '50%', '100%'].map((y) => <span key={`h${y}`} className="is-h" style={{ top: y }} />)}
            {[0, 1, 2, 3, 4, 5].flatMap((i) =>
              ['0%', '50%', '100%'].map((y) => <span key={`m${i}${y}`} className="is-m" style={{ left: `${i * 20}%`, top: y }} />),
            )}
          </div>
        </div>
        <div className="v11-logos-more">
          <div className="v11-logos-more-label">{c.moreLabel}</div>
          <p className="sr-only">{ROSTER_NAMES}</p>
          <div
            className="v11-logos-marq"
            tabIndex={0}
            role="region"
            aria-label="Additional clients we have worked with — scrolls automatically, pauses on hover or focus"
          >
            <div className="v11-logos-marq-track">
              {renderTickerSet(false)}
              {renderTickerSet(true)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
