/* eslint-disable @typescript-eslint/no-require-imports -- Zapier's platform loads apps as CommonJS modules */
'use strict';

/**
 * The LoudFace Site Check app on Zapier. It is a thin client of the public API documented at
 * https://www.loudface.co/site-check/docs: an API key (made on the Site Check account page) signs every request.
 */
const { version } = require('./package.json');
const { version: platformVersion } = require('zapier-platform-core');

const API = 'https://www.loudface.co/api/v1';

const sampleCheck = {
  id: 'k3v9q2m8x1p7r4ta',
  status: 'finished',
  site: 'https://acme.com/',
  created_at: '2026-12-10T09:04:11.020Z',
  finished_at: '2026-12-10T09:13:52.448Z',
  report_url: 'https://www.loudface.co/site-check/r/k3v9q2m8x1p7r4ta',
  pages_checked: 49,
  links_checked: 1240,
  problems: 1,
  findings: [
    {
      severity: 'high',
      kind: 'dead_button',
      title: '"Start free trial" does nothing when clicked',
      page_url: 'https://acme.com/',
      device: 'desktop',
      evidence: 'Pressed twice: the page did not change, open anything or go anywhere.',
      target_url: null,
      http_status: null,
      screenshot_url: 'https://www.loudface.co/api/site-check/shot/k3v9q2m8x1p7r4ta/0',
    },
  ],
};

const checkFields = [
  { key: 'id', label: 'Check ID' },
  { key: 'status', label: 'Status' },
  { key: 'site', label: 'Site' },
  { key: 'report_url', label: 'Report link' },
  { key: 'created_at', label: 'Started at' },
  { key: 'finished_at', label: 'Finished at' },
  { key: 'reason', label: 'Why it did not finish' },
  { key: 'pages_checked', label: 'Pages read', type: 'integer' },
  { key: 'links_checked', label: 'Links and images opened', type: 'integer' },
  { key: 'problems', label: 'Problems found', type: 'integer' },
];

/** Every request carries the key; an API error comes back as its own sentence, not a bare status code. */
const addApiKey = (request, z, bundle) => {
  request.headers.Authorization = `Bearer ${bundle.authData.api_key}`;
  // The platform otherwise turns a 429 into its generic "Too Many Requests" before explainErrors runs,
  // and our 429 means a daily limit, not a burst to retry.
  request.throwForThrottlingEarly = false;
  return request;
};
const explainErrors = (response, z) => {
  if (response.status === 401) throw new z.errors.Error('The API key was not accepted. Make a new one on your Site Check account page.', 'AuthenticationError', 401);
  if (response.status >= 400) {
    const body = response.data; // undefined when the error page is not JSON (a gateway timeout)
    const message = body && typeof body.error === 'string' ? body.error : `The Site Check API answered ${response.status}.`;
    throw new z.errors.Error(message, response.status === 429 ? 'DailyLimitReached' : 'ApiError', response.status);
  }
  return response;
};

/** Adds the problems as one readable block, so a Slack or email step can use them without a loop. */
const withSummary = (check) => ({
  ...check,
  problems_text: (check.findings || [])
    .map((f) => `[${f.severity}] ${f.title}${f.page_url ? ` (${f.page_url}${f.device ? `, ${f.device}` : ''})` : ''}`)
    .join('\n'),
});

module.exports = {
  version,
  platformVersion,
  flags: { cleanInputData: false },

  authentication: {
    type: 'custom',
    fields: [
      {
        key: 'api_key',
        label: 'API key',
        required: true,
        type: 'password',
        helpText: 'Make one on your [Site Check account page](https://www.loudface.co/site-check/docs#key). It starts with lf_sc_.',
      },
    ],
    test: { url: `${API}/me` },
    connectionLabel: '{{email}}',
  },

  beforeRequest: [addApiKey],
  afterResponse: [explainErrors],

  triggers: {
    check_finished: {
      key: 'check_finished',
      noun: 'Site check',
      display: {
        label: 'Site Check Finished',
        description: 'Triggers when a site check you started from Zapier or the API finishes or fails, with every problem it found.',
      },
      operation: {
        type: 'polling',
        perform: async (z) => {
          const response = await z.request({ url: `${API}/checks`, params: { done: 'true', limit: '25' } });
          return response.data.checks.map(withSummary);
        },
        sample: withSummary(sampleCheck),
        outputFields: [...checkFields, { key: 'problems_text', label: 'Problems, one per line' }],
      },
    },
  },

  creates: {
    run_check: {
      key: 'run_check',
      noun: 'Site check',
      display: {
        label: 'Run a Site Check',
        description: 'Checks up to 50 pages of a site: every link and image, and each page on a laptop and a phone. The result arrives about ten minutes later through the Site Check Finished trigger.',
      },
      operation: {
        inputFields: [
          { key: 'url', label: 'Website', required: true, helpText: 'The site to check, for example acme.com.' },
        ],
        perform: async (z, bundle) => {
          const response = await z.request({ url: `${API}/checks`, method: 'POST', body: { url: bundle.inputData.url } });
          return response.data;
        },
        sample: { id: sampleCheck.id, status: 'running', site: sampleCheck.site, created_at: sampleCheck.created_at, report_url: sampleCheck.report_url },
        outputFields: checkFields.slice(0, 5),
      },
    },
  },
};
