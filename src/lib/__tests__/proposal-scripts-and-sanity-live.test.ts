/**
 * Client-pricing script boundary (private Sanity dataset) and removal of unused SanityLive SSE.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isValidProposalToken } from '../proposal-token';

const ROOT = process.cwd();

describe('Proposal seed scripts boundary', () => {
  it('contains no client-specific proposal seed or update scripts in scripts/', () => {
    const scripts = readdirSync(join(ROOT, 'scripts'));
    const clientProposalScripts = scripts.filter(
      (f) => /^(create|update)-proposal-.+\.(m?js|ts)$/i.test(f),
    );
    assert.deepEqual(
      clientProposalScripts,
      [],
      `Found committed client proposal script(s): ${clientProposalScripts.join(', ')}`,
    );
    assert.ok(scripts.includes('create-proposal.mjs'), 'generic scripts/create-proposal.mjs must exist');

    const gitignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
    assert.match(gitignore, /scripts\/local-proposals\//);
    assert.match(gitignore, /scripts\/create-proposal-\*\.mjs/);
  });

  it('runs scripts/create-proposal.mjs --dry-run with a synthetic fixture and enforces 3-month validity', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lf-proposal-test-'));
    const inputPath = join(dir, 'sample.json');
    try {
      writeFileSync(
        inputPath,
        JSON.stringify({
          clientName: 'Example Corp',
          title: 'Growth Proposal',
          sections: [
            {
              _type: 'pricingTiersSection',
              heading: 'Investment',
              tiers: [{ name: 'Starter', price: '$1,000', cadence: 'per month' }],
            },
          ],
        }),
      );

      const stdout = execFileSync(
        process.execPath,
        [join(ROOT, 'scripts/create-proposal.mjs'), `--input=${inputPath}`, '--dry-run'],
        { encoding: 'utf8' },
      );
      const doc = JSON.parse(stdout) as {
        _id: string;
        _type: string;
        token: string;
        accessCode: string;
        status: string;
        validUntil: string;
        sections: Array<{ _key?: string; tiers?: Array<{ _key?: string }> }>;
      };

      assert.equal(doc._type, 'proposal');
      assert.equal(doc.status, 'draft');
      assert.equal(isValidProposalToken(doc.token), true);
      assert.match(doc.accessCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      assert.match(doc._id, /^proposal\.example-corp\./);
      assert.ok(doc.sections[0]._key, 'missing _key on section');
      assert.ok(doc.sections[0].tiers?.[0]._key, 'missing _key on tier');

      const daysOut = Math.floor((Date.parse(`${doc.validUntil}T23:59:59.999Z`) - Date.now()) / 86_400_000);
      assert.ok(daysOut >= 89, `expected validUntil >= 90 days out, got ${daysOut}`);

      // Refuses short validity dates unless explicitly overridden.
      assert.throws(() => {
        execFileSync(
          process.execPath,
          [join(ROOT, 'scripts/create-proposal.mjs'), `--input=${inputPath}`, '--dry-run', '--valid-until=2026-12-01'],
          { stdio: 'pipe' },
        );
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Dead <SanityLive /> removed from public (site) layout', () => {
  it('does not import or mount SanityLive in src/app/(site)/layout.tsx and removes src/lib/sanity.live.ts', () => {
    const layout = readFileSync(join(ROOT, 'src/app/(site)/layout.tsx'), 'utf8');
    assert.doesNotMatch(layout, /SanityLive/);
    assert.doesNotMatch(layout, /sanity\.live/);
    assert.match(layout, /isDraftMode && <VisualEditing \/>/, 'draft-mode VisualEditing must remain intact');
    assert.equal(existsSync(join(ROOT, 'src/lib/sanity.live.ts')), false);
  });
});
