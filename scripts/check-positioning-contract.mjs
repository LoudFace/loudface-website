import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = (path) => readFileSync(resolve(root, path), 'utf8');
const errors = [];

const masters = [
  'src/app/layout.tsx',
  'src/app/(site)/page.tsx',
  'src/app/opengraph-image.tsx',
  'src/app/home-v3/HeroV3.tsx',
  'src/data/content/home-v11.json',
  'src/data/content/services.json',
  'src/app/home-v3/WhatWeDo.tsx',
  'src/app/home-v3/ProcessSteps.tsx',
  'src/app/home-v3/FaqSection.tsx',
  'src/app/(site)/about/page.tsx',
  'src/app/about-v3/HeroAbout.tsx',
  'src/app/about-v3/Story.tsx',
  'src/app/about-v3/Faq.tsx',
  'src/app/(site)/services/page.tsx',
  'src/app/services-v3/data.ts',
  'src/app/service-v3/ServicePageV3.tsx',
  'src/app/seo-for-v3/SeoForPageV3.tsx',
  'src/app/service-v3/data.tsx',
  'src/app/pricing-v3/Tracks.tsx',
  'src/app/pricing-v3/data.ts',
  'src/app/(site)/blog/page.tsx',
  'src/data/content/nav.json',
  'src/app/(site)/ai-instructions/page.tsx',
  'src/app/(site)/careers/page.tsx',
  'src/app/(site)/team/[slug]/page.tsx',
];

const content = new Map(masters.map((path) => [path, source(path)]));
const navigation = JSON.parse(content.get('src/data/content/nav.json'));
const requireText = (path, text) => {
  if (!content.get(path)?.includes(text)) errors.push(`${path}: missing ${JSON.stringify(text)}`);
};
const requireOrder = (path, first, second) => {
  const text = content.get(path) ?? '';
  if (text.indexOf(first) === -1 || text.indexOf(second) === -1 || text.indexOf(first) > text.indexOf(second)) {
    errors.push(`${path}: ${JSON.stringify(first)} must appear before ${JSON.stringify(second)}`);
  }
};
const requireOrderInBlock = (path, start, end, first, second) => {
  const text = content.get(path) ?? '';
  const block = text.slice(text.indexOf(start), text.indexOf(end, text.indexOf(start)));
  if (block.indexOf(first) === -1 || block.indexOf(second) === -1 || block.indexOf(first) > block.indexOf(second)) {
    errors.push(`${path}: ${JSON.stringify(first)} must appear before ${JSON.stringify(second)} in ${start}`);
  }
};
const requireUnique = (label, values) => {
  const duplicates = [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
  for (const duplicate of duplicates) errors.push(`${label}: duplicate ${JSON.stringify(duplicate)}`);
};

requireText('src/app/layout.tsx', 'SEO and AI Search Agency');
requireText('src/app/layout.tsx', 'LoudFace is an SEO and AI search agency.');
requireText('src/app/(site)/page.tsx', 'SEO and AI Search Agency');
requireText('src/data/content/home-v11.json', 'LoudFace is an SEO and AI search agency.');
requireText('src/app/(site)/ai-instructions/page.tsx', 'LoudFace is an SEO and AI search agency.');
requireText('src/app/(site)/services/page.tsx', 'SEO, AI search (AEO and GEO), content and conversion');

for (const [path, text] of content) {
  for (const forbidden of [
    'B2B SaaS web design, SEO, AEO, and growth agency',
    'Webflow Enterprise Partners with 200+ projects delivered',
    'Everything you need to design, build, and grow in Webflow',
    'our primary platform',
    'Most of our clients start with a build',
    'Most of our clients do.',
    'B2B SaaS Websites That Convert',
  ]) {
    if (text.includes(forbidden)) errors.push(`${path}: stale identity phrase ${JSON.stringify(forbidden)}`);
  }
}

const siteLayout = source('src/app/(site)/layout.tsx');
if (siteLayout.includes('Enterprise-Blue-Badge.webp') || siteLayout.includes('fixed bottom-6 right-6')) {
  errors.push('src/app/(site)/layout.tsx: global floating Webflow badge still exists');
}

for (const topic of [
  '"Generative Engine Optimization"',
  '"SEO"',
  '"Answer Engine Optimization"',
  '"Content Strategy"',
  '"Conversion Rate Optimization"',
]) {
  requireOrderInBlock('src/app/layout.tsx', 'knowsAbout: [', 'founder:', topic, '"Webflow Development"');
}
requireOrderInBlock('src/app/(site)/ai-instructions/page.tsx', 'knowsAbout: [', 'areaServed:', "'Generative Engine Optimization'", "'Webflow Development'");
// The service list the services hub and the service pages read (services-v3/data.ts takes SERVICES from it).
const serviceRoutes = JSON.parse(content.get('src/data/content/services.json')).index.entries.map((entry) => entry.slug);
requireUnique('src/data/content/services.json service routes', serviceRoutes);
if (serviceRoutes[0] !== 'seo-aeo') errors.push('src/data/content/services.json: seo-aeo must be the first service');
for (const slug of ['geo-agency', 'seo-aeo', 'organic-growth', 'cro', 'copywriting']) {
  const at = serviceRoutes.indexOf(slug);
  const webflow = serviceRoutes.indexOf('webflow');
  if (at === -1 || (webflow !== -1 && at > webflow)) errors.push(`src/data/content/services.json: ${slug} must be listed, before webflow`);
}

// SEO first in the menu and the footer too.
if (navigation.v11.serviceGroups[0].hrefs[0] !== '/services/seo-aeo') {
  errors.push('src/data/content/nav.json: /services/seo-aeo must lead the Services menu');
}
if (JSON.parse(content.get('src/data/content/home-v11.json')).footer.columns[0].links[0] !== 'SEO') {
  errors.push('src/data/content/home-v11.json: SEO must lead the footer Services column');
}

const rootLayout = source('src/app/layout.tsx');
const offerCatalog = rootLayout.slice(rootLayout.indexOf('hasOfferCatalog:'), rootLayout.indexOf('\n  },\n};', rootLayout.indexOf('hasOfferCatalog:')));
const offerNames = [...offerCatalog.matchAll(/itemOffered: \{ "@type": "Service", name: "([^"]+)" \}/g)].map((match) => match[1]);
requireUnique('src/app/layout.tsx Organization OfferCatalog names', offerNames);
if (offerNames[0] !== 'SEO & AEO') errors.push('src/app/layout.tsx: SEO & AEO must lead the OfferCatalog');

const aiInstructions = source('src/app/(site)/ai-instructions/page.tsx');
const aiKnowsAbout = aiInstructions.slice(aiInstructions.indexOf('knowsAbout: ['), aiInstructions.indexOf('areaServed:', aiInstructions.indexOf('knowsAbout: [')));
const aiKnowsAboutValues = [...aiKnowsAbout.matchAll(/'([^']+)'/g)].map((match) => match[1]);
requireUnique('src/app/(site)/ai-instructions/page.tsx knowsAbout values', aiKnowsAboutValues);

const navTitles = navigation.dropdowns.services.items.map((item) => item.title);
for (const title of [
  'Generative Engine Optimization',
  'SEO/AEO',
  'Organic Growth Program',
  'CRO',
  'Copywriting',
  'Growth Autopilot',
  'UX/UI Design',
]) {
  if (!navTitles.includes(title)) errors.push(`src/data/content/nav.json: missing ${title} service`);
}

// Webflow is expertise, not a service we lead with (Arnel, 2026-10-29): the
// /services/webflow page stays, but it leaves the Services menu and the offered
// services in the site schema, and the old "SEO, AEO, content and Webflow as one
// program" wording may not come back anywhere in the site source.
if (navTitles.includes('Webflow Development')) {
  errors.push('src/data/content/nav.json: Webflow Development is back in the Services menu');
}
if (offerNames.includes('Webflow Development')) {
  errors.push('src/app/layout.tsx: Webflow Development is back in the OfferCatalog');
}
const sourceFiles = execFileSync('git', ['ls-files', 'src/data/content', 'src/app', 'src/components', 'src/lib'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((path) => /\.(json|tsx?|mdx?)$/.test(path) && !path.includes('dev-preview') && !path.includes('__tests__'));
for (const path of sourceFiles) {
  const text = source(path);
  for (const forbidden of [
    'content and Webflow as one program',
    'content, and Webflow as one program',
    'Webflow-native AEO agency',
    'Webflow Premium Partner agency',
    'either Webflow Build or',
    'senior Webflow developers',
    'Webflow delivery articles',
  ]) {
    if (text.includes(forbidden)) errors.push(`${path}: Webflow-first phrase ${JSON.stringify(forbidden)}`);
  }
}

if (errors.length > 0) {
  console.error('Positioning contract failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log('Positioning contract passed.');
