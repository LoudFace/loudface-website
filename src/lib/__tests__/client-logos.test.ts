/**
 * Regression checks for the unified two-tier client logo roster (`src/data/client-logos.ts`).
 *
 * Ensures every logo file exists, SVGs contain vector paths (no `<text>` elements whose
 * system-font metrics leave uneven trailing whitespace across OSes), and every configured
 * box (`w × h`, `propW × propH`) matches the intrinsic artwork aspect ratio so
 * `object-fit: contain` never letterboxes uneven gaps into the scrolling tickers.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PROPOSAL_TICKER_LOGOS,
  ROSTER_CLIENT_LOGOS,
  TOP_CLIENT_LOGOS,
  logoAsset,
} from '../../data/client-logos';

const LOGO_ROOT = join(process.cwd(), 'public', 'images', 'home-v11');
const MAX_RATIO_DRIFT = 0.08;

function intrinsicDimensions(relPath: string): { width: number; height: number } {
  const fullPath = join(LOGO_ROOT, relPath);
  const buf = readFileSync(fullPath);

  if (relPath.endsWith('.png')) {
    // PNG signature (8 bytes) + IHDR length (4) + "IHDR" (4) -> width @ 16, height @ 20 (uint32 BE)
    assert.equal(buf.toString('ascii', 12, 16), 'IHDR', `${relPath} is not a valid PNG`);
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }

  if (relPath.endsWith('.svg')) {
    const svg = buf.toString('utf8');
    const vb = svg.match(/viewBox="([^"]+)"/);
    assert.ok(vb, `${relPath} is missing a viewBox`);
    const nums = vb[1].trim().split(/[\s,]+/).map(Number);
    assert.equal(nums.length, 4, `${relPath} has an invalid viewBox: ${vb[1]}`);
    assert.ok(nums[2] > 0 && nums[3] > 0, `${relPath} viewBox must have positive dimensions`);
    return { width: nums[2], height: nums[3] };
  }

  throw new Error(`Unsupported logo format: ${relPath}`);
}

function assertRatioMatches(relPath: string, boxW: number, boxH: number, context: string) {
  const { width, height } = intrinsicDimensions(relPath);
  const naturalRatio = width / height;
  const boxRatio = boxW / boxH;
  const drift = Math.abs(boxRatio - naturalRatio) / naturalRatio;
  assert.ok(
    drift <= MAX_RATIO_DRIFT,
    `${context} (${relPath}): box ${boxW}x${boxH} (ratio ${boxRatio.toFixed(3)}) drifts ${(drift * 100).toFixed(1)}% from intrinsic ${width}x${height} (ratio ${naturalRatio.toFixed(3)})`,
  );
}

function allLogoPaths(): string[] {
  const paths = new Set<string>();
  for (const logo of TOP_CLIENT_LOGOS) {
    if (logo.logo) paths.add(logo.logo);
    paths.add(logo.darkLogo);
  }
  for (const logo of ROSTER_CLIENT_LOGOS) {
    paths.add(logo.lightLogo);
    paths.add(logo.darkLogo);
  }
  return [...paths];
}

test('all Tier 1 and Tier 2 client logo files exist and logoAsset returns versioned /images/home-v11/ URLs', () => {
  for (const rel of allLogoPaths()) {
    assert.ok(existsSync(join(LOGO_ROOT, rel)), `Missing logo asset: ${rel}`);
    const parsed = new URL(logoAsset(rel), 'https://example.invalid');
    assert.equal(parsed.pathname, `/images/home-v11/${rel}`);
    assert.ok(parsed.searchParams.get('v'), `logoAsset(${rel}) must include cache-busting ?v= param`);
  }
});

test('SVG logos use outlined paths rather than <text> elements', () => {
  for (const rel of allLogoPaths().filter((p) => p.endsWith('.svg'))) {
    const svg = readFileSync(join(LOGO_ROOT, rel), 'utf8');
    assert.ok(
      !/<text[\s>]/i.test(svg),
      `${rel} contains a <text> element; convert text to vector <path> outlines with a tight viewBox so logo spacing stays even across OSes`,
    );
  }
});

test('configured logo boxes match intrinsic artwork aspect ratios without horizontal letterboxing', () => {
  for (const logo of TOP_CLIENT_LOGOS) {
    if (logo.logo) assertRatioMatches(logo.logo, logo.w, logo.h, `TOP ${logo.alt} website`);
    assertRatioMatches(logo.darkLogo, logo.propW, logo.propH, `TOP ${logo.alt} proposal`);
  }
  for (const logo of ROSTER_CLIENT_LOGOS) {
    assertRatioMatches(logo.lightLogo, logo.w, logo.h, `ROSTER ${logo.alt} light`);
    assertRatioMatches(logo.darkLogo, logo.w, logo.h, `ROSTER ${logo.alt} dark`);
  }
  for (const logo of PROPOSAL_TICKER_LOGOS) {
    assertRatioMatches(logo.darkLogo, logo.w, logo.h, `PROPOSAL_TICKER ${logo.alt}`);
  }
});
