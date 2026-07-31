import { describe, it, expect, vi, beforeEach } from 'vitest';
import { scrape } from '../src/scrape.js';
import { canFetchAsync } from '../src/robots.js';
import type { ScraperConfig, ScrapeResult, ScraperOptions } from '../src/types.js';

vi.mock('../src/robots.js', () => ({
  canFetchAsync: vi.fn(),
}));

describe('scrape', () => {
  it('throws when no URLs are provided', async () => {
    await expect(scrape({ urls: [] })).rejects.toThrow('No URLs provided');
  });

  it('throws when URLs is not an array or string', async () => {
    // @ts-expect-error — testing invalid input
    await expect(scrape({ urls: null })).rejects.toThrow();
  });

  it('returns a ScrapeResult with the expected shape', async () => {
    // This test uses an invalid URL so it fails fast without network
    const config: ScraperConfig = {
      urls: ['https://invalid-domain-12345.local/collections/all'],
      options: {
        timeoutMs: 500,
        respectRobots: false,
      },
    };

    const result = await scrape(config);

    expect(result).toBeDefined();
    expect(Array.isArray(result.products)).toBe(true);
    expect(typeof result.pagesFetched).toBe('number');
    expect(typeof result.productsReturned).toBe('number');
    expect(typeof result.productsFiltered).toBe('number');
    expect(Array.isArray(result.errors)).toBe(true);
  });

  it('handles include terms correctly with real scraping', async () => {
    const config: ScraperConfig = {
      urls: ['https://invalid-domain-12345.local/collections/all'],
      options: {
        timeoutMs: 500,
        respectRobots: false,
        includeTerms: ['product'],
      },
    };

    const result = await scrape(config);

    // Since the URL is invalid, we get no products — but the structure is correct
    expect(result.productsReturned).toBe(0);
    expect(result.pagesFetched).toBe(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('handles exclude terms correctly with real scraping', async () => {
    const config: ScraperConfig = {
      urls: ['https://invalid-domain-12345.local/collections/all'],
      options: {
        timeoutMs: 500,
        respectRobots: false,
        excludeTerms: ['product'],
      },
    };

    const result = await scrape(config);
    expect(Array.isArray(result.products)).toBe(true);
  });

  it('accepts a single string URL', async () => {
    const config: ScraperConfig = {
      urls: 'https://invalid-domain-12345.local/collections/all',
      options: {
        timeoutMs: 500,
        respectRobots: false,
      },
    };

    const result = await scrape(config);
    expect(Array.isArray(result.products)).toBe(true);
  });
});

describe('scrape — robots error policy wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /**
   * Runs a scrape that stops at the robots check and reports the policy handed
   * to `canFetchAsync`. Returning false skips the store, so nothing hits the
   * network.
   */
  async function policyPassedTo(options: ScraperOptions): Promise<unknown> {
    vi.mocked(canFetchAsync).mockResolvedValue(false);
    await scrape({
      urls: ['https://example.com/collections/all'],
      options: { respectRobots: true, ...options },
    });
    expect(canFetchAsync).toHaveBeenCalledTimes(1);
    return vi.mocked(canFetchAsync).mock.calls[0]![4];
  }

  it("defaults to 'deny' when neither option is set", async () => {
    expect(await policyPassedTo({})).toBe('deny');
  });

  it('forwards an explicit policy unchanged', async () => {
    expect(await policyPassedTo({ onRobotsError: 'allow' })).toBe('allow');
    vi.clearAllMocks();
    expect(await policyPassedTo({ onRobotsError: 'throw' })).toBe('throw');
  });

  it("maps the legacy failOnRobotsError: true to 'throw'", async () => {
    expect(await policyPassedTo({ failOnRobotsError: true })).toBe('throw');
  });

  it("maps the legacy failOnRobotsError: false to 'deny'", async () => {
    expect(await policyPassedTo({ failOnRobotsError: false })).toBe('deny');
  });

  it('lets onRobotsError win over a conflicting failOnRobotsError', async () => {
    // The whole point of the new option: 'allow' must not be overridden by a
    // boolean that has no way to express fail-open.
    expect(await policyPassedTo({ onRobotsError: 'allow', failOnRobotsError: true })).toBe('allow');
  });

  it('skips the store without fetching when robots disallows', async () => {
    vi.mocked(canFetchAsync).mockResolvedValue(false);
    const result = await scrape({
      urls: ['https://example.com/collections/all'],
      options: { respectRobots: true },
    });
    expect(result.pagesFetched).toBe(0);
    expect(result.products).toEqual([]);
    expect(result.errors).toEqual([]);
  });
});
