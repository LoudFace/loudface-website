import 'server-only';
import crypto from 'node:crypto';
import { customAlphabet } from 'nanoid';
import { createClient, type RedisClientType } from 'redis';
import {
  CHECK_ID_LENGTH,
  CHECK_ID_PATTERN,
  CHECKS_PER_DAY,
  CHECKS_PER_IP_PER_DAY,
  KEEP_DAYS,
  checksPerAccountPerDay,
  ipBucket,
  settled,
  type Check,
  type JobReport,
} from './model';

/**
 * Where the free Site Check keeps its accounts, keys and checks (Redis, the site's only store), how a check is
 * started (through the checker Worker's /public-site-check door, which can start that one workflow and nothing
 * else) and the limits. Every limit fails closed: without Redis no check starts.
 */

const KEEP_S = KEEP_DAYS * 86_400;
export const HISTORY = 50;
/** The job refuses ids outside [a-z0-9][a-z0-9-]{7,63}. */
const newCheckId = customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', CHECK_ID_LENGTH);
const KEY_PREFIX = 'lf_sc_';

const key = {
  account: (accountId: string) => `sitecheck:account:${accountId}`,
  apiKey: (keyHash: string) => `sitecheck:apikey:${keyHash}`,
  check: (id: string) => `sitecheck:check:${id}`,
  finished: (id: string) => `sitecheck:finished:${id}`,
  history: (source: Check['source'], accountId: string) => `sitecheck:history:${source}:${accountId}`,
  count: (scope: string, day: string) => `sitecheck:count:${scope}:${day}`,
};

export interface Account {
  id: string;
  email: string;
  createdAt: string;
  /** sha256 of the live API key; the key itself is shown once and never stored. */
  apiKeyHash?: string;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

let client: RedisClientType | null = null;
async function redis(): Promise<RedisClientType> {
  if (client?.isOpen) return client;
  client = createClient({ url: required('REDIS_URL'), socket: { connectTimeout: 3_000, reconnectStrategy: false } });
  client.on('error', (err) => console.error('[site-check] redis', err));
  await client.connect();
  return client;
}

const sha256 = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const accountIdFor = (email: string) => sha256(`site-check:${email}`).slice(0, 32);
/** The account id an email maps to, without writing anything. */
export const accountIdForEmail = accountIdFor;

export async function getAccount(accountId: string): Promise<Account | null> {
  const raw = await (await redis()).get(key.account(accountId));
  return raw ? (JSON.parse(raw) as Account) : null;
}

/** The account for an email, made on first use: an account is only an email that checks have been run for. */
export async function accountForEmail(email: string): Promise<Account> {
  const r = await redis();
  const account: Account = { id: accountIdFor(email), email, createdAt: new Date().toISOString() };
  await r.set(key.account(account.id), JSON.stringify(account), { NX: true, EX: KEEP_S });
  return (await getAccount(account.id)) as Account;
}

/** A new API key for the account; the old one stops working. Returned once, stored only as a hash. */
export async function issueApiKey(account: Account): Promise<string> {
  const r = await redis();
  const apiKey = KEY_PREFIX + crypto.randomBytes(24).toString('base64url');
  const hash = sha256(apiKey);
  if (account.apiKeyHash) await r.del(key.apiKey(account.apiKeyHash));
  await r.set(key.apiKey(hash), account.id);
  await r.set(key.account(account.id), JSON.stringify({ ...account, apiKeyHash: hash }));
  return apiKey;
}

/** The account a request's `Authorization: Bearer <key>` belongs to, or null. */
export async function accountForRequest(request: Request): Promise<Account | null> {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  if (!match || !match[1].startsWith(KEY_PREFIX)) return null;
  const hash = sha256(match[1]);
  const accountId = await (await redis()).get(key.apiKey(hash));
  const account = accountId ? await getAccount(accountId) : null;
  // A key orphaned by two simultaneous "make key" clicks is no longer the account's live key.
  return account && account.apiKeyHash === hash ? account : null;
}

/* ── checks ── */

export async function getCheck(id: string): Promise<Check | null> {
  if (!CHECK_ID_PATTERN.test(id)) return null;
  const raw = await (await redis()).get(key.check(id));
  return raw ? settled(JSON.parse(raw) as Check) : null;
}

export async function accountChecks(accountId: string, limit = HISTORY, source?: Check['source']): Promise<Check[]> {
  const r = await redis();
  const n = Math.min(limit, HISTORY);
  const sources: Check['source'][] = source ? [source] : ['web', 'api'];
  const lists = await Promise.all(sources.map((src) => r.lRange(key.history(src, accountId), 0, n - 1)));
  const checks = (await Promise.all(lists.flat().map((id) => getCheck(id)))).filter((c): c is Check => c !== null);
  return checks.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, n);
}

export class LimitReached extends Error {}

const COUNT_TTL_S = 2 * 86_400;

/** Count one use against each scope; if any is over its limit, or anything fails, take them all back. */
async function takeAllowance(day: string, scopes: { scope: string; limit: number; message: string }[]): Promise<() => Promise<void>> {
  const r = await redis();
  const taken: string[] = [];
  const giveBack = () => giveBackCounts(r, taken);
  try {
    for (const { scope, limit, message } of scopes) {
      const k = key.count(scope, day);
      const used = (await r.multi().set(k, '0', { NX: true, EX: COUNT_TTL_S }).incr(k).exec())[1];
      taken.push(k);
      if (typeof used !== 'number') throw new Error(`the counter ${scope} did not answer with a number`);
      if (used > limit) throw new LimitReached(message);
    }
  } catch (err) {
    await giveBack().catch((e) => console.error('[site-check] give back failed', e));
    throw err;
  }
  return giveBack;
}

/** Take one use back. The TTL is re-set if the key had expired, so a counter never outlives its day without one. */
async function giveBackCounts(r: RedisClientType, keys: string[]): Promise<void> {
  await Promise.all(keys.map((k) => r.multi().set(k, '0', { NX: true, EX: COUNT_TTL_S }).decr(k).exec()));
}

async function askCheckerToStart(id: string, site: string): Promise<void> {
  const res = await fetch(`${required('SITE_CHECK_START_URL')}/public-site-check`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${required('SITE_CHECK_START_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ check_id: id, url: site }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`the checker did not start check ${id}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

/** Start one check for an account, within the limits. Throws LimitReached with the reason to show. */
export async function startCheck(input: { accountId: string; email: string; site: string; ip: string | null; source: Check['source'] }): Promise<Check> {
  const createdAt = new Date().toISOString();
  // Only the web form is limited per network; an API key already proves who is asking.
  const ip = input.source === 'web' ? ipBucket(input.ip || 'unknown') : null;
  const giveBack = await takeAllowance(createdAt.slice(0, 10), [
    { scope: `account-${input.source}:${input.accountId}`, limit: checksPerAccountPerDay(input.source, input.email), message: 'You have used today’s free check. You can run the next one tomorrow (UTC).' },
    ...(ip !== null ? [{ scope: `ip:${ip}`, limit: CHECKS_PER_IP_PER_DAY, message: 'This network has used today’s free checks. Please try again tomorrow.' }] : []),
    { scope: 'all', limit: CHECKS_PER_DAY, message: 'We have run as many free checks as we can today. Please try again tomorrow.' },
  ]);
  const check: Check = { id: newCheckId(), accountId: input.accountId, site: input.site, source: input.source, createdAt, status: 'running' };
  const r = await redis();
  const history = key.history(input.source, input.accountId);
  try {
    await r.set(key.check(check.id), JSON.stringify(check), { EX: KEEP_S });
    // The account and history are written before the job can call back, so its report always finds the account.
    // An API account already exists and NX leaves it; a new one expires in 30 days unless its check starts.
    await r.set(key.account(input.accountId), JSON.stringify({ id: input.accountId, email: input.email, createdAt }), { EX: KEEP_S, NX: true });
    await r.lPush(history, check.id);
    await r.lTrim(history, 0, HISTORY - 1);
    await r.expire(history, KEEP_S);
    await askCheckerToStart(check.id, check.site);
  } catch (err) {
    // A timed-out call is not proof the checker did not start: the job may be running, so the check and counts stay.
    if (!(err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))) {
      await giveBack().catch((e) => console.error('[site-check] give back failed', e));
      await Promise.all([r.del(key.check(check.id)), r.lRem(history, 1, check.id)]).catch((e) => console.error('[site-check] cleanup failed', e));
      throw err;
    }
    console.error('[site-check] the checker did not answer in time; keeping the check', err);
  }
  await r.persist(key.account(input.accountId));
  return check;
}

/** Store the job's report. Returns the check it finished, or null when it was already finished (a retried callback). */
export async function finishCheck(report: JobReport): Promise<Check | null> {
  const r = await redis();
  const raw = await r.get(key.check(report.checkId));
  if (!raw) throw new Error(`no check ${report.checkId}`);
  const check = JSON.parse(raw) as Check;
  if (check.status !== 'running') return null;
  // Two callbacks at once both see "running"; only the first to take this marker writes.
  if ((await r.set(key.finished(check.id), '1', { NX: true, EX: KEEP_S })) === null) return null;
  const finishedAt = new Date().toISOString();
  const done: Check = report.status === 'finished'
    ? { ...check, status: 'finished', finishedAt, result: report.result }
    : { ...check, status: 'failed', finishedAt, reason: report.reason };
  // A failed check is not refunded: refunds let one key or one stranger's typed email loop failing checks past
  // the site-wide daily cap, or fill an inbox with failure emails.
  await r.set(key.check(check.id), JSON.stringify(done), { KEEPTTL: true });
  return done;
}

/** At most a few account-link emails a day per address, so the form cannot be used to flood a stranger. */
export async function takeLinkAllowance(accountId: string, rawIp: string | null): Promise<() => Promise<void>> {
  const ip = ipBucket(rawIp ?? 'unknown');
  return takeAllowance(new Date().toISOString().slice(0, 10), [
    { scope: `link:${accountId}`, limit: 3, message: 'We have sent this address its link already today. Please check your inbox.' },
    { scope: `link-ip:${ip}`, limit: 5, message: 'This network has asked for too many links today. Please try again tomorrow.' },
    { scope: 'link-all', limit: 300, message: 'We have sent as many links as we can today. Please try again tomorrow.' },
  ]);
}
