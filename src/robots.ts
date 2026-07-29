/**
 * Parses a robots.txt file into a list of rules.
 * Each rule specifies which paths are disallowed for a given user-agent.
 */
interface RobotsRule {
  userAgent: string;
  path: string;
}

function parseRobotsTxt(robotsTxt: string): RobotsRule[] {
  const lines = robotsTxt.split('\n');
  let currentUserAgent: string | null = null;
  const rules: RobotsRule[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const colonIndex = trimmed.indexOf(':');
    if (colonIndex === -1) continue;

    const key = trimmed.substring(0, colonIndex).trim().toLowerCase();
    const value = trimmed.substring(colonIndex + 1).trim();

    if (key === 'user-agent') {
      currentUserAgent = value.toLowerCase();
    } else if (key === 'disallow' && currentUserAgent && value) {
      rules.push({ userAgent: currentUserAgent, path: value });
    }
  }

  return rules;
}

/**
 * Normalises a path so it always starts with '/'.
 */
function normalisePath(path: string): string {
  return path.startsWith('/') ? path : '/' + path;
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

  const rules = parseRobotsTxt(robotsTxt);
  const normalisedPath = normalisePath(path);
  const userAgentLower = userAgent.toLowerCase();

  // Collect rules specific to this user-agent, then wildcard rules as fallback.
  const specificRules = rules
    .filter(r => r.userAgent === userAgentLower)
    .map(r => r.path);

  const wildcardRules = rules
    .filter(r => r.userAgent === '*')
    .map(r => r.path);

  const applicableRules = specificRules.length > 0 ? specificRules : wildcardRules;

  for (const disallowed of applicableRules) {
    if (disallowed === '/' || normalisedPath.startsWith(disallowed)) {
      return false;
    }
  }

  return true;
}

/**
 * Fetches the robots.txt for a given origin and checks whether a path is allowed.
 *
 * Defaults to allowing the path if robots.txt cannot be fetched (e.g. 404 or network error).
 */
export async function canFetchAsync(
  origin: string,
  path: string,
  userAgent: string,
  timeoutMs?: number,
): Promise<boolean> {
  try {
    const axios = (await import('axios')).default;
    const robotsUrl = `${origin.replace(/\/+$/, '')}/robots.txt`;
    const response = await axios.get<string>(robotsUrl, {
      timeout: timeoutMs ?? 5000,
      headers: { 'User-Agent': userAgent },
    });
    return canFetch(response.data, userAgent, path);
  } catch (err: unknown) {
    const errorObj = err as { response?: { status?: number }; message?: string };
    // A 404 means no robots.txt — that's fine, allow everything.
    // Any other error is also treated as "allowed" to be safe.
    if (errorObj.response?.status !== 404) {
      // Silently ignore — returning true is the safe default.
    }
    return true;
  }
}
