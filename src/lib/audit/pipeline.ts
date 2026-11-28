import { createClient, type RedisClientType } from 'redis';
import type {
  AuditRecord,
  AuditResults,
  AuditDiagnostics,
  SlideDataQuality,
  ApiCallTrace,
  BrandBaselineData,
  CompetitorContextData,
  CategoryVisibilityData,
} from './types';
import { runBrandBaseline } from './phases/brand-baseline';
import { runCompetitorContext } from './phases/competitor-context';
import { runCategoryVisibility } from './phases/category-visibility';
import { mentionsBrand } from './analysis';
import { scrapeGroundTruth } from './ground-truth';
import { extractPhase1Insights } from './extract-phase1';
import { TraceCollector } from './dataforseo';
import { recordBenchmark } from './benchmarks';
import {
  calculateScores,
  calculatePlatformBreakdown,
  generateActionItems,
} from './scoring';

const AUDIT_TTL = 60 * 60 * 24 * 30; // 30 days

/**
 * Defend against LLM-emitted paths that would produce ugly CTAs: ensure a
 * leading slash, strip any accidental origin, collapse double slashes, and
 * cap to ~60 chars. We don't validate slug characters because the path is
 * a SUGGESTION shown to the user — they write the actual page.
 */
function normalizeSuggestedPath(raw: string): string {
  if (!raw || typeof raw !== 'string') return '/';
  let out = raw.trim();
  // Drop scheme + host if the model emitted a full URL.
  out = out.replace(/^https?:\/\/[^/]+/i, '');
  // Ensure leading slash.
  if (!out.startsWith('/')) out = `/${out}`;
  // Collapse duplicate slashes.
  out = out.replace(/\/{2,}/g, '/');
  // Strip trailing slash (except root).
  if (out.length > 1) out = out.replace(/\/+$/, '');
  if (out.length > 80) out = out.slice(0, 80);
  return out || '/';
}

/**
 * Strip trailing filler words that slip past the LLM's word-count hint
 * ("digital marketing agency that" → "digital marketing agency"). Prevents
 * garbled query templates like "Top digital marketing agency that providers".
 */
function sanitizeCategory(raw: string): string {
  const trailingFillers = /\s+(that|which|for|with|of|and|the|a|an|in|on|to|by)$/i;
  let out = raw.trim().replace(/\s+/g, ' ');
  while (trailingFillers.test(out)) {
    out = out.replace(trailingFillers, '');
  }
  return out;
}

// ─── Deadline Skip Defaults ─────────────────────────────────────────
// Used when a phase is skipped because runAudit's overall deadline has
// already elapsed. Shapes must satisfy the same types the real phase
// functions return so downstream scoring/diagnostics code doesn't need to
// know a phase was skipped.

function emptyBrandBaseline(): BrandBaselineData {
  return {
    queries: [],
    brandRecognitionScore: 0,
    accurateInfo: [],
    inaccuracies: [],
    gaps: [],
    gapsWithSuggestions: [],
  };
}

function emptyCompetitorContext(): CompetitorContextData {
  return {
    competitors: [],
    queries: [],
    competitiveRecommendationRate: 0,
    shareOfVoiceByCompetitor: {},
  };
}

function emptyCategoryVisibility(category: string, inferredIndustry: string): CategoryVisibilityData {
  return {
    queries: [],
    categoryDiscoveryRate: 0,
    inferredCategory: category,
    inferredIndustry,
  };
}

/** Combine the trace-derived partial-data reason with a deadline-triggered one, if any. */
function combinePartialReasons(traceReason?: string, deadlineReason?: string): string | undefined {
  if (traceReason && deadlineReason) return `${deadlineReason} ${traceReason}`;
  return traceReason ?? deadlineReason;
}

// ─── Redis Client (reuse across invocations in warm lambdas) ─────────

const REDIS_CONNECT_TIMEOUT_MS = 3_000;
const REDIS_RETRY_COOLDOWN_MS = 30_000;
const MAX_MEMORY_RECORDS = 50;

let redisClient: RedisClientType | null = null;
let redisCooldownUntil = 0;

/**
 * Bounded per-instance fallback store used only when Redis is suspended or
 * unreachable, so in-flight audits started via after() can still progress and
 * render on the same warm instance instead of hard-failing every POST.
 */
const memoryRecords = new Map<string, { record: AuditRecord; expiresAt: number }>();

function readMemoryRecord(id: string): AuditRecord | null {
  const entry = memoryRecords.get(id);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryRecords.delete(id);
    return null;
  }
  return structuredClone(entry.record);
}

function writeMemoryRecord(record: AuditRecord): void {
  const now = Date.now();
  if (!memoryRecords.has(record.id) && memoryRecords.size >= MAX_MEMORY_RECORDS) {
    for (const [key, entry] of memoryRecords) {
      if (entry.expiresAt <= now) memoryRecords.delete(key);
    }
    while (memoryRecords.size >= MAX_MEMORY_RECORDS) {
      const oldestKey = memoryRecords.keys().next().value;
      if (oldestKey === undefined) break;
      memoryRecords.delete(oldestKey);
    }
  }
  memoryRecords.set(record.id, {
    record: structuredClone(record),
    expiresAt: now + AUDIT_TTL * 1000,
  });
}

export async function getRedis(): Promise<RedisClientType> {
  if (redisClient?.isOpen) return redisClient;

  const url = process.env.REDIS_URL;
  if (!url) {
    throw new Error('REDIS_URL is not set');
  }

  if (Date.now() < redisCooldownUntil) {
    throw new Error('Redis temporarily unavailable (cooldown active)');
  }

  const client: RedisClientType = createClient({
    url,
    socket: {
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      // Fail fast when Redis is suspended/unreachable so fallback paths run
      // immediately; the next request after REDIS_RETRY_COOLDOWN_MS reconnects.
      reconnectStrategy: false,
    },
  });
  client.on('error', (err) => console.error('[Redis]', err));

  try {
    await client.connect();
    redisClient = client;
    redisCooldownUntil = 0;
    return client;
  } catch (err) {
    redisClient = null;
    redisCooldownUntil = Date.now() + REDIS_RETRY_COOLDOWN_MS;
    await client.close().catch(() => undefined);
    throw err;
  }
}

// ─── KV Helpers ─────────────────────────────────────────────────────

export async function getAuditRecord(id: string): Promise<AuditRecord | null> {
  try {
    const redis = await getRedis();
    const raw = await redis.get(`audit:${id}`);
    if (raw) return JSON.parse(raw) as AuditRecord;
    return readMemoryRecord(id);
  } catch (err) {
    const fallback = readMemoryRecord(id);
    if (fallback) return fallback;
    throw err;
  }
}

export async function setAuditRecord(record: AuditRecord): Promise<void> {
  try {
    const redis = await getRedis();
    await redis.set(`audit:${record.id}`, JSON.stringify(record), { EX: AUDIT_TTL });
  } catch (err) {
    console.warn('[Audit] Redis unavailable for setAuditRecord, using bounded in-memory fallback:', err);
    writeMemoryRecord(record);
  }
}

/**
 * Whole-record GET→mutate→SET. Two concurrent per-phase workers (the
 * onProgress callbacks passed into runBrandBaseline/runCompetitorContext/
 * runCategoryVisibility) both call this, so a stale read can land after a
 * newer one. Two guards keep that race from doing real damage without a
 * full atomic (Lua) rewrite:
 *   1. Never write over a terminal status — a slow stale write landing
 *      after 'complete'/'failed' was already persisted would silently flip
 *      the UI back to "processing" forever.
 *   2. Never let progress regress — a stale write from an earlier phase
 *      finishing after a later phase already reported higher progress would
 *      make the progress bar visibly jump backwards.
 */
async function updateProgress(
  id: string,
  progress: number,
  currentPhase: string,
): Promise<void> {
  const record = await getAuditRecord(id);
  if (!record) return;
  if (record.status === 'complete' || record.status === 'failed') return;
  if (progress < record.progress) return;
  record.progress = progress;
  record.currentPhase = currentPhase;
  await setAuditRecord(record);
}

// ─── Main Pipeline ──────────────────────────────────────────────────

/**
 * Run the full audit pipeline for a given audit ID.
 * Updates KV progress as it goes. Stores final results on completion.
 */
export async function runAudit(id: string): Promise<void> {
  const record = await getAuditRecord(id);
  if (!record) {
    console.error(`[Audit] Record not found: ${id}`);
    return;
  }

  const { companyName, contactName, url } = record.input;
  const domain = url
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');

  console.log(
    `[Audit] Starting ${id} for ${companyName} (${domain})${contactName ? ` — contact: ${contactName}` : ''}`,
  );

  // Create a trace collector to track all API calls
  const tracer = new TraceCollector();
  const auditStart = Date.now();

  /**
   * Soft overall deadline for the pipeline. Vercel Pro functions cap at
   * ~300s; 230s leaves ~70s of headroom to finish scoring, build
   * diagnostics, and persist even if the check fires deep into a phase.
   * Without this, a run that's slow-but-not-failing (every DFS call
   * succeeding, just each taking 15-20s across 3 phases × several
   * platforms) could exhaust the function budget mid-phase and never reach
   * either the success path or the catch block — leaving the record stuck
   * in 'processing' forever with no way for the UI to know it's dead.
   */
  const AUDIT_DEADLINE_MS = 230_000;
  let deadlineReason: string | undefined;
  /** Checked before starting each phase. Returns true (and skips ahead) once. */
  function checkDeadline(phaseLabel: string): boolean {
    if (Date.now() - auditStart <= AUDIT_DEADLINE_MS) return false;
    if (!deadlineReason) {
      deadlineReason = `Audit hit its time budget before ${phaseLabel} could run — showing results from what completed in time.`;
      console.warn(`[Audit] Deadline exceeded before ${phaseLabel} (${id})`);
    }
    return true;
  }

  try {
    // ─── Ground Truth Scrape ──────────────────────────────────────
    // One fetch of the target site, used to anchor every downstream LLM
    // extraction against the brand's own story (disambiguation + claim-checking).
    await updateProgress(id, 1, 'Reading your website...');
    const groundTruth = await scrapeGroundTruth(url);
    if (!groundTruth) {
      console.warn(`[Audit] Ground-truth scrape failed for ${url} — extraction will run with domain only.`);
    } else {
      console.log(`[Audit] Ground truth confidence=${groundTruth.confidence}, title="${groundTruth.title.slice(0, 60)}"`);
    }

    // ─── Phase 1: Brand Baseline ──────────────────────────────────
    let brandBaseline: BrandBaselineData;
    let phase1: Awaited<ReturnType<typeof extractPhase1Insights>> | null = null;
    let aiCompetitors: { name: string; mentionCount: number }[] = [];
    let category = 'business';
    // 2-4 alternate category framings (e.g. "web design agency", "SEO agency"
    // for a "Webflow agency") — broadens Phase 3's unbranded query sampling
    // beyond the single specific_category string. See extractPhase1Insights.
    let categoryAliases: string[] = [];
    let inferredIndustry = 'business';
    let richEntityType = 'other';
    // Downstream phases take a narrow 'product' | 'service' | 'brand' trio (query-template selector).
    // - 'service': agencies/publishers → "Best X agencies/providers"
    // - 'brand': consumer-brand/ecommerce/marketplace → "Best X brands" (no "software/tools/platforms")
    // - 'product': saas/other → "Best X software/tools"
    let entityType: 'product' | 'service' | 'brand' = 'product';
    let categoryConfidence: 'high' | 'medium' | 'low' = 'low';
    let lowEntityConfidence = true;

    if (checkDeadline('brand recognition analysis (Phase 1)')) {
      brandBaseline = emptyBrandBaseline();
    } else {
      await updateProgress(id, 3, 'Analyzing brand recognition across AI platforms...');

      brandBaseline = await runBrandBaseline(
        companyName,
        domain,
        async (pct) => {
          await updateProgress(
            id,
            pct,
            'Testing how AI platforms perceive your brand...',
          );
        },
        tracer,
      );

      // ─── Phase 1 Structured Extraction ────────────────────────────
      // Replaces ~900 lines of regex analysis with a single schema-constrained
      // LLM call grounded on the ground-truth scrape.
      await updateProgress(id, 38, 'Synthesizing Phase 1 findings...');
      phase1 = await extractPhase1Insights({
        companyName,
        domain,
        groundTruth,
        brandBaseline,
        tracer,
      });

      // Fall back to conservative defaults if extraction fails entirely.
      category = sanitizeCategory(
        phase1?.categorization.specific_category
          || phase1?.categorization.broad_category
          || 'business',
      );
      categoryAliases = (phase1?.categorization.category_aliases ?? [])
        .map((a) => sanitizeCategory(a))
        .filter(Boolean)
        .slice(0, 4); // cap enforced here since the schema can't use maxItems (Azure)
      inferredIndustry = sanitizeCategory(phase1?.categorization.industry || 'business');
      richEntityType = phase1?.categorization.entity_type || 'other';
      entityType =
        richEntityType === 'agency' || richEntityType === 'publisher'
          ? 'service'
          : richEntityType === 'consumer-brand' || richEntityType === 'ecommerce' || richEntityType === 'marketplace'
            ? 'brand'
            : 'product';
      categoryConfidence = phase1?.entity_disambiguation.confidence ?? 'low';
      lowEntityConfidence =
        !phase1
        || phase1.entity_disambiguation.is_correct_entity === false
        || (brandBaseline.brandRecognitionScore < 10 && categoryConfidence === 'low');

      if (lowEntityConfidence) {
        console.log(
          `[Audit] Low entity confidence: ${phase1?.entity_disambiguation.wrong_entity_description || 'extraction unavailable'}`,
        );
      }

      // Overwrite the regex-derived findings with the structured extraction.
      // accurate/inaccurate/gaps become plain strings for UI compatibility —
      // the richer objects live on the extraction result if we want them later.
      if (phase1) {
        brandBaseline.accurateInfo = phase1.brand_knowledge.accurate_claims.map((c) => c.claim);
        // Deterministic enforcement of the "absence is not contradiction" rule.
        // The extraction prompt forbids absence-based inaccuracies, but the model
        // still slips (a live audit flagged LoudFace's real $5k/mo pricing as an
        // "error" because the homepage ground truth doesn't state pricing). If
        // why_wrong is phrased as "the ground truth doesn't mention X" rather
        // than an actual contradiction, it's a gap, not an inaccuracy — drop it
        // here (the gaps list already covers missing-info coaching).
        const ABSENCE_ONLY =
          /ground truth (?:contains no|does not (?:mention|state|include|specify|provide|list|confirm)|has no|provides no|makes no mention|is silent)|no (?:mention|information) (?:of|about)|not (?:mentioned|stated|confirmed) (?:in|by) the ground truth/i;
        const CONTRADICTION =
          /(?:contradict|actually|in fact|whereas|but the (?:site|ground truth)|the (?:site|ground truth) (?:says|states|describes|shows|lists))|not the|instead of|rather than/i;
        brandBaseline.inaccuracies = phase1.brand_knowledge.inaccurate_claims
          .filter((c) => !ABSENCE_ONLY.test(c.why_wrong) || CONTRADICTION.test(c.why_wrong))
          .map((c) => `${c.claim} (${c.why_wrong})`);
        brandBaseline.gaps = phase1.brand_knowledge.knowledge_gaps.map((g) => g.gap);
        brandBaseline.gapsWithSuggestions = phase1.brand_knowledge.knowledge_gaps.map((g) => ({
          gap: g.gap,
          suggestedPath: normalizeSuggestedPath(g.suggested_page_path),
        }));
      }

      // Competitors extracted from Phase 1 responses, used by Phase 2 as cross-validation.
      aiCompetitors = (phase1?.competitors_mentioned ?? []).map((c) => ({
        name: c.name,
        mentionCount: c.mention_count,
      }));

      console.log(
        `[Audit] Phase 1 extraction: category="${category}", entityType="${entityType}", confidence="${categoryConfidence}", correctEntity=${phase1?.entity_disambiguation.is_correct_entity}, competitors=${aiCompetitors.map((c) => `${c.name}(${c.mentionCount})`).join(', ') || '(none)'}`,
      );
    }

    // ─── Phase 2: Competitor Context ──────────────────────────────
    let competitorContext: CompetitorContextData;
    let competitorSource: 'dataforseo-labs' | 'ai-extracted' | 'hardcoded' = 'hardcoded';

    if (checkDeadline('competitor context analysis (Phase 2)')) {
      competitorContext = emptyCompetitorContext();
    } else {
      await updateProgress(id, 41, 'Identifying your competitors...');

      const competitorResult = await runCompetitorContext(
        companyName,
        domain,
        category,
        async (pct) => {
          await updateProgress(
            id,
            pct,
            'Measuring competitive recommendation rates...',
          );
        },
        entityType,
        tracer,
        aiCompetitors,
      );

      // Extract competitorSource for diagnostics, pass the rest as CompetitorContextData
      ({ competitorSource, ...competitorContext } = competitorResult);
    }

    // ─── Phase 3: Category Visibility ─────────────────────────────
    let categoryVisibility: CategoryVisibilityData;

    if (checkDeadline('category visibility analysis (Phase 3)')) {
      categoryVisibility = emptyCategoryVisibility(category, inferredIndustry);
    } else {
      await updateProgress(id, 71, 'Testing category discovery queries...');

      categoryVisibility = await runCategoryVisibility(
        companyName,
        domain,
        category,
        categoryAliases,
        inferredIndustry,
        async (pct) => {
          await updateProgress(
            id,
            pct,
            'Checking your visibility in unbranded searches...',
          );
        },
        entityType,
        tracer,
      );

      // ─── Phase 3 SoV Population ───────────────────────────────────
      // For each competitor, count how many Phase 3 (unbranded category) responses
      // mention them. This is the only place brand + competitors are measured on
      // identical prompts, so it's the only fair Share of Voice comparison.
      //
      // Important: we use mentionsBrand() (not substring match) so short names
      // like "Slack" don't match "slackers" and domain roots match as whole tokens.
      const allPhase3Results = categoryVisibility.queries.flatMap((q) => q.results);
      const phase3Total = allPhase3Results.length;

      if (phase3Total > 0) {
        for (const comp of competitorContext.competitors) {
          let mentions = 0;
          for (const r of allPhase3Results) {
            if (!r.rawResponse) continue;
            if (mentionsBrand(r.rawResponse, comp.name, comp.domain)) {
              mentions++;
            }
          }
          competitorContext.shareOfVoiceByCompetitor[comp.name] = Math.round(
            (mentions / phase3Total) * 100,
          );
        }
      }
    }

    // ─── Scoring ──────────────────────────────────────────────────
    // Always run scoring, even if the deadline has already tripped above —
    // it's pure computation over whatever data made it this far, and running
    // it is how we guarantee the pipeline lands on a terminal 'complete'
    // state instead of stopping mid-flight.
    await updateProgress(id, 91, 'Calculating your audit scores...');

    const scores = calculateScores(
      brandBaseline,
      competitorContext,
      categoryVisibility,
    );

    // Platform breakdown uses only Phase 1 (brand baseline) — branded queries where
    // we directly ask about the company. Phase 2/3 are unbranded/competitor queries
    // where the brand intentionally may not appear, which would deflate mention rates.
    const brandResults = brandBaseline.queries.flatMap((q) => q.results);
    const platformBreakdown = calculatePlatformBreakdown(brandResults, domain);

    // Generate action items
    const actionItems = generateActionItems(
      scores,
      brandBaseline,
      competitorContext,
      categoryVisibility,
    );

    const results: AuditResults = {
      scores,
      brandBaseline,
      competitorContext,
      categoryVisibility,
      platformBreakdown,
      actionItems,
    };

    // ─── Build Diagnostics ──────────────────────────────────────
    const traceSummary = tracer.getSummary();
    const slideData = buildSlideDataQuality(results, competitorSource, category, richEntityType);
    const wrongEntityDescription = phase1?.entity_disambiguation.is_correct_entity === false
      ? phase1.entity_disambiguation.wrong_entity_description
      : undefined;
    const partialDataReason = combinePartialReasons(detectPartialData(tracer.getTraces()), deadlineReason);

    const diagnostics: AuditDiagnostics = {
      ...traceSummary,
      totalDurationMs: Date.now() - auditStart,
      traces: tracer.getTraces(),
      competitorSource,
      inferredCategory: category,
      inferredEntityType: richEntityType,
      categoryConfidence,
      lowEntityConfidence,
      wrongEntityDescription,
      partialDataReason,
      slideData,
    };

    if (partialDataReason) {
      console.warn(`[Audit] Partial data detected: ${partialDataReason}`);
    }

    // Log diagnostics summary
    console.log(`[Audit] Diagnostics: ${diagnostics.successfulCalls}/${diagnostics.totalApiCalls} calls succeeded, ${diagnostics.failedCalls} failed, ${diagnostics.emptyCalls} empty. Cost: $${diagnostics.totalCostUsd}. Duration: ${Math.round(diagnostics.totalDurationMs / 1000)}s`);

    // ─── Store Complete Results ────────────────────────────────────
    const completeRecord: AuditRecord = {
      ...record,
      status: 'complete',
      progress: 100,
      currentPhase: 'Audit complete',
      completedAt: new Date().toISOString(),
      results,
      diagnostics,
    };

    await setAuditRecord(completeRecord);
    console.log(`[Audit] Complete: ${id}`);

    // Persist this audit into the category benchmark bucket (if it's a
    // high-confidence, full-data run — recordBenchmark skips partial ones).
    try {
      const redis = await getRedis();
      await recordBenchmark(redis, completeRecord);
    } catch (err) {
      console.warn('[Audit] recordBenchmark failed (non-fatal):', err);
    }
  } catch (err) {
    console.error(`[Audit] Failed: ${id}`, err);

    // Still save diagnostics on failure
    const traceSummary = tracer.getSummary();
    const diagnostics: AuditDiagnostics = {
      ...traceSummary,
      totalDurationMs: Date.now() - auditStart,
      traces: tracer.getTraces(),
      competitorSource: 'hardcoded',
      inferredCategory: '',
      inferredEntityType: '',
      slideData: {},
    };

    const failedRecord: AuditRecord = {
      ...record,
      status: 'failed',
      currentPhase: 'Audit failed',
      error: err instanceof Error ? err.message : 'Unknown error',
      diagnostics,
    };

    await setAuditRecord(failedRecord);
  }
}

// ─── Partial-Data Detection ────────────────────────────────────────

/**
 * If any single phase had ≥30% of its calls fail or return empty, the
 * numbers derived from that phase are unreliable — the user should see a
 * banner explaining the gap so they don't treat a noisy grade as authoritative.
 *
 * Observed flake: Patagonia audit hit 40/41 Phase 1 HTTP 500s from DataForSEO
 * but the pipeline still produced a Grade A from Phase 2/3 data, giving a
 * misleading recognition=0% with a strong overall score.
 */
function detectPartialData(traces: ApiCallTrace[]): string | undefined {
  const phaseLabels: Record<ApiCallTrace['phase'], string> = {
    'brand-baseline': 'branded-query recognition',
    'competitor-context': 'competitor recommendation rate',
    'category-visibility': 'category visibility',
    'competitor-discovery': 'competitor discovery',
  };

  const byPhase = new Map<ApiCallTrace['phase'], { total: number; bad: number }>();
  for (const t of traces) {
    const phase = t.phase;
    if (!phase) continue;
    const entry = byPhase.get(phase) ?? { total: 0, bad: 0 };
    entry.total++;
    if (t.status === 'error' || t.status === 'empty') entry.bad++;
    byPhase.set(phase, entry);
  }

  const affected: string[] = [];
  for (const [phase, stats] of byPhase) {
    if (stats.total < 4) continue; // too small a sample for the ratio to be meaningful
    const badRatio = stats.bad / stats.total;
    if (badRatio >= 0.3) {
      const label = phaseLabels[phase] ?? phase;
      affected.push(`${label} (${stats.bad}/${stats.total} calls)`);
    }
  }

  if (affected.length === 0) return undefined;

  return `Some parts of this audit ran on partial data — ${affected.join(' and ')} could not be measured reliably. Results below reflect what we could capture; rerun for a fuller read.`;
}

// ─── Slide Data Quality ─────────────────────────────────────────────

/**
 * Build per-slide data quality diagnostics.
 * Maps each slide to its data sources, whether it has data, and key metrics.
 */
function buildSlideDataQuality(
  results: AuditResults,
  competitorSource: string,
  category: string,
  entityType: string,
): Record<string, SlideDataQuality> {
  const { scores, brandBaseline, competitorContext, categoryVisibility, platformBreakdown, actionItems } = results;

  const allBrandResults = brandBaseline.queries.flatMap((q) => q.results);
  const allCompResults = competitorContext.queries.flatMap((q) => q.results);
  const allCatResults = categoryVisibility.queries.flatMap((q) => q.results);

  const brandMentioned = allBrandResults.filter((r) => r.mentioned).length;
  const brandTotal = allBrandResults.length;
  const compMentioned = allCompResults.filter((r) => r.mentioned).length;
  const compTotal = allCompResults.length;
  const catMentioned = allCatResults.filter((r) => r.mentioned).length;
  const catTotal = allCatResults.length;

  return {
    'Slide 1 – Scorecard': {
      hasData: true,
      status: `Grade ${scores.overallGrade}. All scores derived from API data.`,
      source: 'Calculated from all 3 phases',
      metrics: {
        discoveryVisibility: scores.discoveryVisibility,
        shareOfVoice: scores.shareOfVoice,
        platformCoverage: scores.platformCoverage,
        competitiveStanding: scores.competitiveStanding,
        overallGrade: scores.overallGrade,
      },
    },
    'Slide 3 – Brand Baseline': {
      hasData: brandTotal > 0,
      status: `${brandMentioned}/${brandTotal} responses mention the brand (${brandBaseline.brandRecognitionScore}%). ${brandBaseline.queries.length} queries × 4 platforms.`,
      source: 'Phase 1: 6 branded queries via DataForSEO LLM Responses Live',
      metrics: {
        queries: brandBaseline.queries.length,
        totalResponses: brandTotal,
        mentions: brandMentioned,
        recognitionScore: brandBaseline.brandRecognitionScore,
      },
    },
    'Slide 4 – What AI Gets Right': {
      hasData: brandBaseline.accurateInfo.length > 0,
      status: brandBaseline.accurateInfo.length > 0
        ? `${brandBaseline.accurateInfo.length} relevant facts extracted. Filtered for entity relevance (excluded non-matching entities with same name).`
        : 'No accurate facts could be extracted. AI responses may not contain factual claims about the brand, or all mentions refer to different entities.',
      source: 'Phase 1 raw responses → relevance-scored sentence extraction',
      metrics: {
        factsExtracted: brandBaseline.accurateInfo.length,
        responsesWithMentions: allBrandResults.filter((r) => r.mentioned && r.rawResponse).length,
      },
    },
    'Slide 5 – Gaps & Inaccuracies': {
      hasData: brandBaseline.gaps.length > 0 || brandBaseline.inaccuracies.length > 0,
      status: `${brandBaseline.gaps.length} gaps, ${brandBaseline.inaccuracies.length} inaccuracies identified.`,
      source: 'Phase 1: platform mention/citation analysis',
      metrics: {
        gaps: brandBaseline.gaps.length,
        inaccuracies: brandBaseline.inaccuracies.length,
      },
    },
    'Slide 6 – Competitor Context': {
      hasData: competitorContext.competitors.length > 0,
      status: `${competitorContext.competitors.length} competitors tracked (source: ${competitorSource}). ${compMentioned}/${compTotal} competitor query responses mention the brand.`,
      source: competitorSource === 'dataforseo-labs'
        ? 'DataForSEO Labs Competitors Domain API → LLM Responses'
        : `Hardcoded competitor list → Phase 2: ${competitorContext.queries.length} queries via LLM Responses`,
      metrics: {
        competitors: competitorContext.competitors.length,
        competitorSource,
        recommendationRate: competitorContext.competitiveRecommendationRate,
        queriesRun: competitorContext.queries.length,
        brandMentionsInCompQueries: compMentioned,
      },
    },
    'Slide 7 – Competitive Gap (Share of Voice)': {
      hasData: Object.keys(competitorContext.shareOfVoiceByCompetitor).length > 0,
      status: `Share of voice calculated for ${Object.keys(competitorContext.shareOfVoiceByCompetitor).length} competitors. Brand SoV: ${scores.shareOfVoice}%.`,
      source: 'Phase 2: competitor query responses analyzed for brand vs competitor mentions',
      metrics: {
        brandShareOfVoice: scores.shareOfVoice,
        ...competitorContext.shareOfVoiceByCompetitor,
      },
    },
    'Slide 8 – Category Visibility': {
      hasData: catTotal > 0,
      status: `${catMentioned}/${catTotal} unbranded category responses mention the brand. Category: "${category}" (${entityType}). Discovery rate: ${categoryVisibility.categoryDiscoveryRate}%.`,
      source: `Phase 3: ${categoryVisibility.queries.length} unbranded queries via LLM Responses`,
      metrics: {
        inferredCategory: category,
        entityType,
        discoveryRate: categoryVisibility.categoryDiscoveryRate,
        queriesRun: categoryVisibility.queries.length,
        mentions: catMentioned,
        totalResponses: catTotal,
      },
    },
    'Slide 10 – Platform Breakdown': {
      hasData: true,
      status: 'Calculated from Phase 1 (branded queries only). Mention rate = % of branded queries where the platform mentions the brand.',
      source: 'Phase 1 results grouped by platform',
      metrics: {
        chatgpt_mentionRate: platformBreakdown.chatgpt.mentionRate,
        claude_mentionRate: platformBreakdown.claude.mentionRate,
        gemini_mentionRate: platformBreakdown.gemini.mentionRate,
        perplexity_mentionRate: platformBreakdown.perplexity.mentionRate,
      },
    },
    'Slide 13 – Action Plan': {
      hasData: actionItems.length > 0,
      status: `${actionItems.length} action items generated based on score thresholds.`,
      source: 'Rule-based generation from scores and gap analysis',
      metrics: {
        totalItems: actionItems.length,
        highPriority: actionItems.filter((i) => i.priority === 'high').length,
        mediumPriority: actionItems.filter((i) => i.priority === 'medium').length,
      },
    },
  };
}
