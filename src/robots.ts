/**
 * robots.txt parsing following RFC 9309 (Robots Exclusion Protocol).
 *
 * Behaviours that a naive implementation tends to get wrong, handled here:
 *
 * - User-agent groups match by *product token*, not by comparing the whole
 *   header. `User-agent: Googlebot` applies to a crawler sending
 *   `Mozilla/5.0 (compatible; Googlebot/2.1; ...)`.
 * - `Allow:` exists and routinely carves exceptions out of a broad `Disallow:`.
 * - An empty `Disallow:` grants blanket permission to that group, and the group
 *   still suppresses the `*` fallback even though it contributes no rules.
 * - The most specific (longest) matching rule wins, with `Allow` breaking ties.
 * - Paths may contain `*` wildcards and a `$` end anchor.
 */
import { createLogger } from './logger.js';
import type { RobotsErrorPolicy } from './types.js';

export type RobotsRuleType = 'allow' | 'disallow';

export interface RobotsRule {
  type: RobotsRuleType;
  /** The path pattern exactly as written, e.g. `/private/` or `/*.pdf$`. */
  pattern: string;
}

export interface RobotsGroup {
  /** Lower-cased product tokens this group applies to, e.g. `['googlebot']`. */
  userAgents: string[];
  rules: RobotsRule[];
  /** Seconds requested between requests, when the group specifies one. */
  crawlDelay: number | null;
}

export interface RobotsTxt {
  groups: RobotsGroup[];
  /** Sitemap URLs, which are file-scoped rather than group-scoped. */
  sitemaps: string[];
}

const WILDCARD = '*';

/** Strips a trailing comment and surrounding whitespace. */
function stripComment(line: string): string {
  const hash = line.indexOf('#');
  return (hash === -1 ? line : line.slice(0, hash)).trim();
}

export function parseRobots(robotsTxt: string | null | undefined): RobotsTxt {
  const result: RobotsTxt = { groups: [], sitemaps: [] };
  if (!robotsTxt) return result;

  let current: RobotsGroup | null = null;
  // Consecutive `User-agent:` lines share one group; the first non-agent
  // directive closes the header, so a later agent line starts a new group.
  let inHeader = false;

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = stripComment(rawLine);
    if (!line) continue;

    const colonIndex = line.indexOf(':');
    if (colonIndex === -1) continue;

    const field = line.slice(0, colonIndex).trim().toLowerCase();
    const value = line.slice(colonIndex + 1).trim();

    if (field === 'user-agent') {
      if (!current || !inHeader) {
        current = { userAgents: [], rules: [], crawlDelay: null };
        result.groups.push(current);
      }
      if (value) current.userAgents.push(value.toLowerCase());
      inHeader = true;
      continue;
    }

    inHeader = false;

    if (field === 'sitemap') {
      if (value) result.sitemaps.push(value);
      continue;
    }
    if (!current) continue;

    if (field === 'allow' || field === 'disallow') {
      // An empty value is meaningful but contributes no rule: `Disallow:` means
      // "nothing is disallowed". The group's existence is what matters, since
      // it stops the `*` group from applying.
      if (value) current.rules.push({ type: field, pattern: value });
      continue;
    }

    if (field === 'crawl-delay') {
      const seconds = Number.parseFloat(value);
      if (Number.isFinite(seconds) && seconds >= 0) current.crawlDelay = seconds;
    }
  }

  return result;
}

/**
 * Picks the group governing `userAgent`, per RFC 9309 §2.2.1: the longest
 * matching product token wins, falling back to the `*` group.
 */
export function selectGroup(robots: RobotsTxt, userAgent: string): RobotsGroup | null {
  const ua = userAgent.toLowerCase();

  let best: RobotsGroup | null = null;
  let bestLength = -1;
  let wildcard: RobotsGroup | null = null;

  for (const group of robots.groups) {
    for (const token of group.userAgents) {
      if (token === WILDCARD) {
        if (!wildcard) wildcard = group;
        continue;
      }
      if (ua.includes(token) && token.length > bestLength) {
        best = group;
        bestLength = token.length;
      }
    }
  }

  return best ?? wildcard;
}

/**
 * Normalises a path so it always starts with '/'.
 */
function normalisePath(path: string): string {
  const withSlash = path.startsWith('/') ? path : '/' + path;
  try {
    return decodeURIComponent(withSlash);
  } catch {
    return withSlash;
  }
}

/** Compiles a robots path pattern, honouring `*` wildcards and the `$` anchor. */
function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;

  const source = normalisePath(body)
    .split(WILDCARD)
    .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');

  return new RegExp(`^${source}${anchored ? '$' : ''}`);
}

/**
 * Cache of compiled patterns, bounded because its keys come from remote
 * robots.txt bodies: an unbounded map would grow for the lifetime of a
 * long-running crawl, driven by third-party content.
 *
 * Eviction is LRU, which `Map`'s insertion ordering gives us for free — a
 * re-inserted key moves to the back, so the oldest key is always first.
 */
const PATTERN_CACHE_LIMIT = 1_000;
const patternCache = new Map<string, RegExp>();

/** Gets a compiled RegExp for a pattern, using the cache. */
function getPatternRegExp(pattern: string): RegExp {
  const cached = patternCache.get(pattern);
  if (cached) {
    // Refresh recency so hot patterns survive eviction.
    patternCache.delete(pattern);
    patternCache.set(pattern, cached);
    return cached;
  }

  const re = patternToRegExp(pattern);
  if (patternCache.size >= PATTERN_CACHE_LIMIT) {
    const oldest = patternCache.keys().next().value;
    if (oldest !== undefined) patternCache.delete(oldest);
  }
  patternCache.set(pattern, re);
  return re;
}

interface RuleMatch {
  type: RobotsRuleType;
  specificity: number;
}

function matchRule(rule: RobotsRule, path: string): RuleMatch | null {
  if (!getPatternRegExp(rule.pattern).test(path)) return null;
  // RFC 9309 ranks by the length of the pattern, not the length of the match.
  return { type: rule.type, specificity: rule.pattern.length };
}

/**
 * Checks whether a given user-agent is allowed to fetch a path based on robots.txt content.
 *
 * Returns `true` if fetching is allowed, `false` if disallowed.
 * If `robotsTxt` is empty or `path` is empty, returns `true` (assume allowed).
 */
export function canFetch(
  robotsTxt: string | null | undefined,
  userAgent: string,
  path: string | null | undefined,
): boolean {
  if (!robotsTxt || !path) return true;

  const group = selectGroup(parseRobots(robotsTxt), userAgent);
  if (!group) return true;

  const target = normalisePath(path);

  let winner: RuleMatch | null = null;
  for (const rule of group.rules) {
    const match = matchRule(rule, target);
    if (!match) continue;
    if (
      !winner ||
      match.specificity > winner.specificity ||
      // Equally specific rules resolve in favour of Allow.
      (match.specificity === winner.specificity && match.type === 'allow')
    ) {
      winner = match;
    }
  }

  return winner ? winner.type === 'allow' : true;
}

/** The crawl delay that applies to `userAgent`, in seconds, if one is declared. */
export function crawlDelayFor(
  robotsTxt: string | null | undefined,
  userAgent: string,
): number | null {
  if (!robotsTxt) return null;
  return selectGroup(parseRobots(robotsTxt), userAgent)?.crawlDelay ?? null;
}

/** Sitemap URLs declared in robots.txt. */
export function sitemapsFrom(robotsTxt: string | null | undefined): string[] {
  return parseRobots(robotsTxt).sitemaps;
}

export type RobotsOutcome = 'parse' | 'allow-all' | 'disallow-all';

/**
 * How to treat a robots.txt response by status.
 *
 * A missing policy (404/410 and other 4xx) means the site published no
 * restrictions. Anything that leaves the policy *unknown* — auth failures, rate
 * limiting, or a server error — fails closed instead: a transient 502 is not
 * permission to crawl a site that may well disallow it.
 */
export function robotsOutcomeForStatus(status: number): RobotsOutcome {
  if (status >= 200 && status < 300) return 'parse';
  if (status === 401 || status === 403 || status === 429) return 'disallow-all';
  if (status >= 400 && status < 500) return 'allow-all';
  return 'disallow-all';
}

/** Accepts the legacy `failOnError` boolean alongside the named policies. */
function normalisePolicy(value: RobotsErrorPolicy | boolean | undefined): RobotsErrorPolicy {
  if (value === true) return 'throw';
  if (value === false || value === undefined) return 'deny';
  return value;
}

/**
 * Fetches the robots.txt for a given origin and checks whether a path is allowed.
 *
 * Indeterminate policies are resolved by `onError`, which defaults to `'deny'`
 * (fail closed). See {@link RobotsErrorPolicy}.
 */
export function canFetchAsync(
  origin: string,
  path: string,
  userAgent: string,
  timeoutMs?: number,
  onError?: RobotsErrorPolicy,
  logger?: ReturnType<typeof createLogger>,
): Promise<boolean>;
/**
 * @deprecated Pass a {@link RobotsErrorPolicy} instead of a boolean — `true`
 * maps to `'throw'` and `false` to `'deny'`.
 */
export function canFetchAsync(
  origin: string,
  path: string,
  userAgent: string,
  timeoutMs: number | undefined,
  failOnError: boolean,
  logger?: ReturnType<typeof createLogger>,
): Promise<boolean>;
export async function canFetchAsync(
  origin: string,
  path: string,
  userAgent: string,
  timeoutMs?: number,
  onError?: RobotsErrorPolicy | boolean,
  logger?: ReturnType<typeof createLogger>,
): Promise<boolean> {
  const policy = normalisePolicy(onError);
  const robotsUrl = `${origin.replace(/\/+$/, '')}/robots.txt`;

  /** Resolves an outcome we could not determine, per `policy`. */
  const indeterminate = (reason: string, cause: unknown): boolean => {
    // `reason` already names the URL, so it stands alone as a message.
    if (policy === 'throw') {
      throw cause instanceof Error ? cause : new Error(reason);
    }
    const verdict = policy === 'allow' ? 'allowed' : 'disallowed';
    logger?.warn(`${reason}; treating as ${verdict}`);
    return policy === 'allow';
  };

  try {
    const axios = (await import('axios')).default;
    const response = await axios.get<string>(robotsUrl, {
      timeout: timeoutMs ?? 5000,
      headers: { 'User-Agent': userAgent },
      maxContentLength: 100_000, // 100KB limit for robots.txt
    });

    const outcome = robotsOutcomeForStatus(response.status ?? 200);
    if (outcome === 'allow-all') return true;
    if (outcome === 'disallow-all') {
      return indeterminate(`robots.txt at ${robotsUrl} returned ${response.status}`, undefined);
    }
    return canFetch(response.data, userAgent, path);
  } catch (err: unknown) {
    const hasResponse =
      typeof err === 'object' &&
      err !== null &&
      'response' in err &&
      typeof (err as { response?: { status?: number } }).response === 'object';
    const status = hasResponse
      ? (err as { response: { status?: number } }).response?.status
      : undefined;

    // A 404 (or similar) means no robots.txt — that's fine, allow everything.
    if (status !== undefined && robotsOutcomeForStatus(status) === 'allow-all') {
      return true;
    }

    // Anything else leaves the policy unknown.
    const msg = err instanceof Error ? err.message : String(err);
    return indeterminate(`Failed to fetch robots.txt from ${origin}: ${msg}`, err);
  }
}
