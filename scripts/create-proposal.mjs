#!/usr/bin/env node
/**
 * Generic parameterized proposal seeder for the PRIVATE `proposals` Sanity dataset.
 *
 * Reads client-specific proposal content and pricing ONLY from an untracked local
 * JSON file (gitignored under `scripts/local-proposals/`). Never commit client
 * pricing, discounts, or client-specific seed scripts to the repository.
 *
 * Usage:
 *   node scripts/create-proposal.mjs --input=scripts/local-proposals/<client>.json --dry-run
 *   node scripts/create-proposal.mjs --input=scripts/local-proposals/<client>.json
 *   node scripts/create-proposal.mjs --input=scripts/local-proposals/<client>.json --status=sent --valid-until=2027-03-01
 *
 * Env:
 *   SANITY_PROPOSALS_WRITE_TOKEN   write token for the proposals dataset
 *                                  (falls back to SANITY_API_TOKEN)
 *   SANITY_PROPOSALS_DATASET       defaults to `proposals`
 *   NEXT_PUBLIC_SANITY_PROJECT_ID  defaults to the LoudFace project
 */

import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@sanity/client';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const has = (name) => args.includes(`--${name}`);

const INPUT_PATH = flag('input', '');
if (!INPUT_PATH) {
  console.error('Missing required --input=<path-to-local-proposal.json> flag.');
  console.error('Store client JSON files under scripts/local-proposals/ (gitignored).');
  process.exit(1);
}

const DRY_RUN = has('dry-run');
const ALLOW_SHORT_VALIDITY = has('allow-short-validity');
const PROJECT_ID = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const DATASET = flag('dataset', process.env.SANITY_PROPOSALS_DATASET || 'proposals');
const WRITE_KEY = process.env.SANITY_PROPOSALS_WRITE_TOKEN || process.env.SANITY_API_TOKEN;

/* Kept in step with src/lib/proposal-token.ts — 32 unambiguous symbols (no 0/O/1/l/I). */
const LOWER_SAFE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz' + '23456789';
const UPPER_SAFE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ' + '23456789';
const MIN_VALIDITY_DAYS = 90;

const pick = (alphabet, length) =>
  Array.from(randomBytes(length), (byte) => alphabet[byte & 31]).join('');

function defaultValidUntil(daysFromNow = MIN_VALIDITY_DAYS) {
  const date = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

function addMissingKeys(value) {
  if (Array.isArray(value)) {
    return value.map((item) => {
      const normalized = addMissingKeys(item);
      if (normalized && typeof normalized === 'object' && !Array.isArray(normalized) && !normalized._key) {
        return { _key: randomUUID().slice(0, 12), ...normalized };
      }
      return normalized;
    });
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = addMissingKeys(v);
    }
    return out;
  }
  return value;
}

const rawInput = JSON.parse(readFileSync(INPUT_PATH, 'utf8'));
if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
  console.error('Input JSON must be an object representing the proposal document.');
  process.exit(1);
}
if (!rawInput.clientName || typeof rawInput.clientName !== 'string') {
  console.error('Input JSON must include a non-empty string "clientName".');
  process.exit(1);
}

const accessToken = flag('token', rawInput.token || pick(LOWER_SAFE_ALPHABET, 26));
const accessCode = flag('code', rawInput.accessCode || `${pick(UPPER_SAFE_ALPHABET, 4)}-${pick(UPPER_SAFE_ALPHABET, 4)}`);
const status = flag('status', rawInput.status || 'draft');
const validUntil = flag('valid-until', rawInput.validUntil || defaultValidUntil());

const validUntilMs = Date.parse(`${validUntil}T23:59:59.999Z`);
if (!Number.isFinite(validUntilMs)) {
  console.error(`Invalid validUntil date "${validUntil}". Use YYYY-MM-DD.`);
  process.exit(1);
}
const daysOut = Math.floor((validUntilMs - Date.now()) / (24 * 60 * 60 * 1000));
if (daysOut < MIN_VALIDITY_DAYS - 1 && !ALLOW_SHORT_VALIDITY) {
  console.error(
    `Refusing validUntil=${validUntil} (${daysOut} days out): proposals must stay open at least 3 months (~${MIN_VALIDITY_DAYS} days). Pass --allow-short-validity to override.`,
  );
  process.exit(1);
}

const slug = rawInput.clientName
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'client';

const doc = addMissingKeys({
  _type: 'proposal',
  ...rawInput,
  _id: rawInput._id || `proposal.${slug}.${accessToken.slice(0, 10)}`,
  token: accessToken,
  accessCode,
  status,
  validUntil,
});

if (DRY_RUN) {
  console.log(JSON.stringify(doc, null, 2));
  console.error(`\n[dry run] would write ${doc._id} to dataset "${DATASET}" on project ${PROJECT_ID ?? '(NEXT_PUBLIC_SANITY_PROJECT_ID unset)'}`);
  process.exit(0);
}

if (!PROJECT_ID) {
  console.error('Missing NEXT_PUBLIC_SANITY_PROJECT_ID. Set it in your environment before writing.');
  process.exit(1);
}

if (!WRITE_KEY) {
  console.error('Missing SANITY_PROPOSALS_WRITE_TOKEN (or SANITY_API_TOKEN). See docs/PROPOSALS.md.');
  process.exit(1);
}

const client = createClient({
  projectId: PROJECT_ID,
  dataset: DATASET,
  apiVersion: '2025-03-29',
  useCdn: false,
  token: WRITE_KEY,
});

const created = await client.createOrReplace(doc);

const base = process.env.PROPOSAL_BASE_URL || 'https://www.loudface.co';
console.log(`Wrote ${created._id} to dataset "${DATASET}".`);
console.log('');
console.log(`  Link:   ${base}/p/${accessToken}`);
console.log(`  Code:   ${accessCode}`);
console.log(`  Status: ${status}${status === 'draft' ? '  (the link 404s until you set it to Sent)' : ''}`);
console.log('');
console.log('Send the link and the code in separate messages.');
