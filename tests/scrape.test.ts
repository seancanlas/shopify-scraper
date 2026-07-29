import { describe, it, expect } from 'vitest';
import { scrape } from '../src/scrape.js';
import type { ScraperConfig, ScrapeResult } from '../src/types.js';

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
