import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SITE_CHECK_SIGNING_SECRET = 'test-signing-secret';

import { accountIdFromToken, accountLinkToken } from '../site-check/token';

const DAY = 86_400_000;

test('a fresh token returns its account id', () => {
  assert.equal(accountIdFromToken(accountLinkToken('acct1')), 'acct1');
});

test('a token with one changed signature character returns null', () => {
  const token = accountLinkToken('acct1');
  const last = token.slice(-1);
  const changed = token.slice(0, -1) + (last === 'A' ? 'B' : 'A');
  assert.equal(accountIdFromToken(changed), null);
});

test('a token whose account id was swapped returns null', () => {
  const [, expires, signature] = accountLinkToken('acct1').split('.');
  assert.equal(accountIdFromToken(`acct2.${expires}.${signature}`), null);
});

test('a token past 7 days returns null', () => {
  const issued = Date.now();
  const token = accountLinkToken('acct1', issued);
  assert.equal(accountIdFromToken(token, issued + 7 * DAY + 1), null);
  assert.equal(accountIdFromToken(token, issued + 7 * DAY - 1000), 'acct1');
});

test('non-string and 2-part input return null', () => {
  assert.equal(accountIdFromToken(undefined), null);
  assert.equal(accountIdFromToken(42), null);
  assert.equal(accountIdFromToken('acct1.123'), null);
});
