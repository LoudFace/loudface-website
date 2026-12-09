import { asset } from '@/lib/assets';
import { MARKS } from './logos';

export type EngineMarkKey = 'chatgpt' | 'perplexity' | 'googleAio';

export interface Engine {
  name: string;
  mark: EngineMarkKey;
  visibility: number;
  rank: number;
  of: number;
}

export type VerdictSource = 'heading' | 'label' | 'judge' | null;

export interface RawAiEngine {
  engine: string;
  name: string;
  visibility: number;
  rank: number | null;
  of: number;
}

const ENTITIES: Record<string, string> = {
  '&middot;': '·',
  '&amp;': '&',
  '&nbsp;': ' ',
  '&#39;': "'",
  '&quot;': '"',
};

export const decode = (s: string) => s.replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m] ?? m);

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Drops a trailing " | Publisher" (or " - ", " — ") when the tail is the publisher's own name. */
export function withoutPublisher(title: string, publisher: string, domain: string): string {
  const m = title.match(/^(.*\S)\s+[|\-–—]\s+([^|\-–—]+)$/);
  if (!m) return title.trim();
  const tail = squash(m[2]);
  const base = squash(domain.split('.')[0]);
  const named = squash(publisher);
  const isPublisher = tail.startsWith(base) || base.startsWith(tail) || tail === named || tail.startsWith(named);
  return isPublisher && m[1].length >= 20 ? m[1].trim() : title.trim();
}

/**
 * The honour's name, read like an award: the list's own words with the year lifted out (shown apart), the entry count
 * dropped (the placement says "of 16"), and trailing separators or " | Reviews & Pricing" tags removed.
 */
export function honourOf(title: string): { honour: string; year: string | null } {
  const year = title.match(/\b(20\d\d)\b/)?.[1] ?? null;
  const honour = title
    .replace(/^(.{20,}?)\s+\|\s+[^|]+$/, '$1')
    .replace(/^20\d\d['’]?s?\s+(?=\S)/i, '')
    .replace(/^((?:The|Top)\s+)?\d+\s+(?=\S)/i, '$1')
    .replace(/\s*\((?:20\d\d)\)/g, '')
    .replace(/\s+(?:in|for)\s+20\d\d\b/gi, '')
    .replace(/\s+20\d\d\b/g, '')
    .replace(/\s*[-–—:|]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { honour: honour.length >= 12 ? honour : title, year };
}

/**
 * A verdict is quoted only when it reads cleanly as the publisher wrote it. Clipped labels, question headings,
 * adjacent metadata spills, and Webflow-credential verdicts are rejected so the tone judge's quote fills in cleanly.
 */
// Aligned with recognition-sync VERDICT_MAX (165) + up to 2 chars for ": " insertion.
const VERDICT_MAX_LEN = 168;
const VERDICT_NOISE = /[“”"]|Minimum deal|Published on|Starting price|Capabilities:/i;

export function cleanVerdict(v: string | null, source: VerdictSource): string | null {
  if (!v) return null;
  let t = decode(v).trim();
  if (source === 'label') t = t.replace(/^(Best for|Good fit for)\s+(?!:)/, '$1: ');
  if (t.length > VERDICT_MAX_LEN) return null;
  if (/\?$/.test(t)) return null;
  if (VERDICT_NOISE.test(t)) return null;
  // Webflow is a credential, not what we are recommended for (Arnel, 2026-10-29): such verdicts are not quoted.
  if (/webflow/i.test(t)) return null;
  return t;
}

/**
 * Resolves a publisher's mark URL: local static override in logos.ts wins (including explicit `null` for sites with
 * no usable mark), and any newly discovered publisher falls back to the Sanity CDN icon uploaded by recognition-sync.
 */
export function resolveMark(domain: string, syncedIconUrl: string | null | undefined): string | null {
  if (Object.prototype.hasOwnProperty.call(MARKS, domain)) {
    const local = MARKS[domain];
    return local ? asset(`/images/recognition/logos/${local}.png`) : null;
  }
  return syncedIconUrl && /^https:\/\//i.test(syncedIconUrl) ? syncedIconUrl : null;
}

const ENGINE_MARK_BY_ID: Record<string, EngineMarkKey> = {
  'openai-0': 'chatgpt',
  'perplexity-0': 'perplexity',
  'google-0': 'googleAio',
};

const ENGINE_MARK_BY_NAME: Record<string, EngineMarkKey> = {
  'ChatGPT UI': 'chatgpt',
  'Perplexity UI': 'perplexity',
  'Google AI Overview': 'googleAio',
};

/** Maps Peec engines by stable channel id (with display-name fallback) without crashing on unmapped channels. */
export function mapEngines(raw: RawAiEngine[]): Engine[] {
  const engines: Engine[] = [];
  for (const e of raw) {
    const mark = ENGINE_MARK_BY_ID[e.engine] ?? ENGINE_MARK_BY_NAME[e.name];
    if (!mark) {
      console.warn(`[recognition] Skipping unmapped AI engine from Peec: ${e.engine} (${e.name})`);
      continue;
    }
    if (e.rank == null) {
      console.warn(`[recognition] Skipping AI engine without a rank: ${e.name}`);
      continue;
    }
    engines.push({ name: e.name, mark, visibility: e.visibility, rank: e.rank, of: e.of });
  }
  engines.sort((a, b) => a.rank - b.rank);
  if (!engines.length) throw new Error('Recognition: no supported AI engines returned by recognition-ai-standing');
  return engines;
}
