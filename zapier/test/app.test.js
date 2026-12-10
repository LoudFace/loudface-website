/* eslint-disable @typescript-eslint/no-require-imports -- Zapier's platform loads apps as CommonJS modules */
'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const App = require('../index');

test('the app has the action and trigger the listing promises, signed by an API key', () => {
  assert.equal(App.authentication.type, 'custom');
  assert.equal(App.authentication.test.url, 'https://www.loudface.co/api/v1/me');
  assert.ok(App.triggers.check_finished.operation.sample.id);
  assert.ok(App.creates.run_check.operation.sample.id);
});

test('every request carries the key as a bearer token', () => {
  const request = App.beforeRequest[0]({ headers: {} }, {}, { authData: { api_key: 'lf_sc_test' } });
  assert.equal(request.headers.Authorization, 'Bearer lf_sc_test');
  assert.equal(request.throwForThrottlingEarly, false, 'our 429 sentence must reach explainErrors');
});

test('an API refusal reaches the Zap as the API’s own sentence', () => {
  class FakeError extends Error { constructor(message, type, status) { super(message); this.type = type; this.status = status; } }
  const z = { errors: { Error: FakeError } };
  assert.throws(() => App.afterResponse[0]({ status: 429, data: { error: 'You have used today’s free check.' } }, z), (e) => e.message === 'You have used today’s free check.' && e.type === 'DailyLimitReached');
  assert.throws(() => App.afterResponse[0]({ status: 401, data: {} }, z), (e) => e.type === 'AuthenticationError');
  assert.throws(() => App.afterResponse[0]({ status: 504, data: undefined }, z), (e) => e.message === 'The Site Check API answered 504.');
  const ok = { status: 200, data: {} };
  assert.equal(App.afterResponse[0](ok, z), ok);
});
