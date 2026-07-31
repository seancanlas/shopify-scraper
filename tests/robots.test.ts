import { describe, it, expect, vi, beforeEach } from 'vitest';
import { canFetch, canFetchAsync, crawlDelayFor, sitemapsFrom } from '../src/robots.js';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
  },
}));

describe('canFetch', () => {
  it('returns true when robotsTxt is empty', () => {
    expect(canFetch('', 'my-bot', '/products.json')).toBe(true);
  });

  it('returns true when robotsTxt is null', () => {
    expect(canFetch(null, 'my-bot', '/products.json')).toBe(true);
  });

  it('returns true when path is not disallowed', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'my-bot', '/products.json')).toBe(true);
  });

  it('returns false when path is disallowed', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /products.json\n';
    expect(canFetch(robotsTxt, 'my-bot', '/products.json')).toBe(false);
  });

  it('returns false when root is disallowed', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /\n';
    expect(canFetch(robotsTxt, 'my-bot', '/products.json')).toBe(false);
  });

  it('respects user-agent specific rules', () => {
    const robotsTxt = 'User-agent: my-bot\nDisallow: /private/\n\nUser-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'my-bot', '/private/page')).toBe(false);
    expect(canFetch(robotsTxt, 'my-bot', '/public/page')).toBe(true);
  });

  it('falls back to wildcard rules when no specific user-agent rules exist', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'some-bot', '/admin/page')).toBe(false);
    expect(canFetch(robotsTxt, 'some-bot', '/public/page')).toBe(true);
  });

  it('returns true for paths that only partially match a disallowed prefix', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'my-bot', '/admin')).toBe(true);
    expect(canFetch(robotsTxt, 'my-bot', '/admin/settings')).toBe(false);
  });
});

describe('RFC 9309 conformance', () => {
  it('matches a user-agent group by product token, not the whole header', () => {
    const robotsTxt = 'User-agent: Googlebot\nDisallow: /no';
    expect(
      canFetch(robotsTxt, 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://google.com/bot)', '/no'),
    ).toBe(false);
  });

  it('honours Allow as an exception to a broad Disallow', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /\nAllow: /products.json';
    expect(canFetch(robotsTxt, 'my-bot', '/products.json')).toBe(true);
    expect(canFetch(robotsTxt, 'my-bot', '/admin')).toBe(false);
  });

  it('resolves conflicting rules by longest matching pattern', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /a/\nAllow: /a/b/';
    expect(canFetch(robotsTxt, 'my-bot', '/a/b/c')).toBe(true);
    expect(canFetch(robotsTxt, 'my-bot', '/a/z')).toBe(false);
  });

  it('treats an empty Disallow as blanket permission for that group', () => {
    const robotsTxt = 'User-agent: Googlebot\nDisallow:\n\nUser-agent: *\nDisallow: /';
    expect(canFetch(robotsTxt, 'Googlebot', '/anything')).toBe(true);
    expect(canFetch(robotsTxt, 'my-bot', '/anything')).toBe(false);
  });

  it('applies a rule set to every user-agent listed in the group', () => {
    const robotsTxt = 'User-agent: alpha\nUser-agent: beta\nDisallow: /x';
    expect(canFetch(robotsTxt, 'alpha', '/x')).toBe(false);
    expect(canFetch(robotsTxt, 'beta', '/x')).toBe(false);
  });

  it('supports * wildcards and the $ end anchor', () => {
    expect(canFetch('User-agent: *\nDisallow: /*.pdf', 'my-bot', '/docs/a.pdf')).toBe(false);
    expect(canFetch('User-agent: *\nDisallow: /*.php$', 'my-bot', '/i.php')).toBe(false);
    expect(canFetch('User-agent: *\nDisallow: /*.php$', 'my-bot', '/i.php?q=1')).toBe(true);
  });

  it('strips inline comments from rule values', () => {
    expect(canFetch('User-agent: *\nDisallow: /admin # staff', 'my-bot', '/admin')).toBe(false);
  });

  it('stays correct once the pattern cache starts evicting', () => {
    // The compiled-pattern cache is bounded (LRU), so a robots.txt with more
    // distinct patterns than the limit forces eviction mid-evaluation. Results
    // must not depend on what happens to be cached.
    const patterns = Array.from({ length: 1_500 }, (_, i) => `Disallow: /bulk-${i}/`);
    const robotsTxt = `User-agent: *\n${patterns.join('\n')}`;

    expect(canFetch(robotsTxt, 'my-bot', '/bulk-0/page')).toBe(false);
    expect(canFetch(robotsTxt, 'my-bot', '/bulk-1499/page')).toBe(false);
    expect(canFetch(robotsTxt, 'my-bot', '/bulk-1500/page')).toBe(true);
    // Re-check the first pattern: it was evicted during the pass above.
    expect(canFetch(robotsTxt, 'my-bot', '/bulk-0/page')).toBe(false);
  });

  it('reads Crawl-delay and Sitemap directives', () => {
    const robotsTxt = 'User-agent: *\nCrawl-delay: 10\nDisallow:\n\nSitemap: https://s/sitemap.xml';
    expect(crawlDelayFor(robotsTxt, 'my-bot')).toBe(10);
    expect(sitemapsFrom(robotsTxt)).toEqual(['https://s/sitemap.xml']);
  });
});

describe('canFetchAsync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns false when robots.txt cannot be fetched (network error)', async () => {
    // Fails closed: an unreachable robots.txt leaves the policy unknown, and a
    // transient failure is not permission to crawl a site that may disallow it.
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(new Error('ENOTFOUND'));
    const result = await canFetchAsync(
      'https://nonexistent-domain.local',
      '/products.json',
      'my-bot',
      100,
    );
    expect(result).toBe(false);
  });

  it('returns true when robots.txt is genuinely absent (404)', async () => {
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(
      Object.assign(new Error('Request failed'), { response: { status: 404 } }),
    );
    const result = await canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000);
    expect(result).toBe(true);
  });

  it('returns false when robots.txt returns a server error', async () => {
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(
      Object.assign(new Error('Bad Gateway'), { response: { status: 502 } }),
    );
    const result = await canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000);
    expect(result).toBe(false);
  });

  it('still throws when failOnError is set', async () => {
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(new Error('ENOTFOUND'));
    await expect(
      canFetchAsync('https://example.com', '/products.json', 'my-bot', 100, true),
    ).rejects.toThrow('ENOTFOUND');
  });

  it('returns false when robots.txt disallows the path', async () => {
    const axios = await import('axios');
    axios.default.get.mockResolvedValue({ data: 'User-agent: *\nDisallow: /products.json' });
    const result = await canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000);
    expect(result).toBe(false);
  });

  it('returns true when robots.txt allows the path', async () => {
    const axios = await import('axios');
    axios.default.get.mockResolvedValue({ data: 'User-agent: *\nDisallow: /admin/' });
    const result = await canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000);
    expect(result).toBe(true);
  });
});

describe('canFetchAsync — RobotsErrorPolicy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const networkError = () => new Error('ENOTFOUND');
  const serverError = () =>
    Object.assign(new Error('Bad Gateway'), { response: { status: 502 } });

  describe.each([
    ['a network error', networkError],
    ['a 502', serverError],
  ])('on %s', (_label, makeError) => {
    it("'allow' fails open", async () => {
      const axios = await import('axios');
      axios.default.get.mockRejectedValue(makeError());
      await expect(
        canFetchAsync('https://example.com', '/products.json', 'my-bot', 100, 'allow'),
      ).resolves.toBe(true);
    });

    it("'deny' fails closed", async () => {
      const axios = await import('axios');
      axios.default.get.mockRejectedValue(makeError());
      await expect(
        canFetchAsync('https://example.com', '/products.json', 'my-bot', 100, 'deny'),
      ).resolves.toBe(false);
    });

    it("'throw' re-raises", async () => {
      const axios = await import('axios');
      axios.default.get.mockRejectedValue(makeError());
      await expect(
        canFetchAsync('https://example.com', '/products.json', 'my-bot', 100, 'throw'),
      ).rejects.toThrow();
    });

    it('defaults to deny when no policy is given', async () => {
      const axios = await import('axios');
      axios.default.get.mockRejectedValue(makeError());
      await expect(
        canFetchAsync('https://example.com', '/products.json', 'my-bot', 100),
      ).resolves.toBe(false);
    });
  });

  it("'allow' does not override a policy that actually parsed", async () => {
    // Fail-open only covers *indeterminate* outcomes. A reachable robots.txt
    // that disallows the path is still obeyed.
    const axios = await import('axios');
    axios.default.get.mockResolvedValue({ data: 'User-agent: *\nDisallow: /products.json' });
    await expect(
      canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000, 'allow'),
    ).resolves.toBe(false);
  });

  it("'deny' still allows a genuinely absent robots.txt (404)", async () => {
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(
      Object.assign(new Error('Not Found'), { response: { status: 404 } }),
    );
    await expect(
      canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000, 'deny'),
    ).resolves.toBe(true);
  });

  it('maps the legacy failOnError=true boolean to throw', async () => {
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(networkError());
    await expect(
      canFetchAsync('https://example.com', '/products.json', 'my-bot', 100, true),
    ).rejects.toThrow('ENOTFOUND');
  });

  it('maps the legacy failOnError=false boolean to deny', async () => {
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(networkError());
    await expect(
      canFetchAsync('https://example.com', '/products.json', 'my-bot', 100, false),
    ).resolves.toBe(false);
  });
});
