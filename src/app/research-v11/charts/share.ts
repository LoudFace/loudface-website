import { stegaClean } from '@sanity/client/stega';
import type { ResearchFigure } from '../contract';
import { drawChart } from './draw';
import { esc, wrap } from './text';

// A fixed drawing width keeps the exported chart legible even on a phone.
export function shareCard(raw: ResearchFigure, paperUrl: string, logoHref: string) {
  const figure = stegaClean(raw);
  const url = stegaClean(paperUrl);
  const chart = drawChart(figure.spec, {
    width: 760, ground: 'colour', tone: 'butter', size: 'lg', lightCard: true, logoHref,
  });
  let y = 44;
  function lines(text: string, size: number, weight: number) {
    return wrap(text, 720, size, weight).map(line => {
      y += Math.ceil(size * 1.4);
      return `<text x="40" y="${y}" font-size="${size}" font-weight="${weight}">${esc(line)}</text>`;
    }).join('');
  }
  const title = lines(figure.title, 25, 700);
  const top = y + 28;
  y = top + chart.height + 12;
  const footer = [figure.source, figure.note, url].filter(Boolean)
    .map(line => lines(line!, 14, 400)).join('');
  const height = y + 36;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="${height}" viewBox="0 0 840 ${height}" font-family="Arial,sans-serif" fill="#1a1040">
    <rect width="840" height="${height}" fill="white"/>
    <rect width="840" height="6" fill="#3d38cf"/>
    <text x="40" y="40" font-size="17" font-weight="700" fill="#3d38cf">LoudFace Research</text>
    ${title}<g transform="translate(40 ${top})">${chart.svg}</g>${footer}</svg>`;
  // Sanity array keys survive reordering and changes to figure numbering.
  const src = new URL('/api/research-chart', url);
  src.searchParams.set('slug', new URL(url).pathname.split('/').pop()!);
  src.searchParams.set('key', figure.key);
  const embed = `<figure><img src="${esc(src.href)}" width="840" height="${height}" alt="${esc(figure.title)}" style="max-width:100%;height:auto"><figcaption><a href="${esc(url)}">Source: LoudFace Research</a></figcaption></figure>`;
  return { svg, height, embed };
}
