import { describe, it, expect, vi, beforeEach } from 'vitest';
import { scrape } from '../src/scrape.js';
import type { ShopifyProduct, ShopifyProductsResponse } from '../src/types.js';

// axios is mocked only in this file — vi.mock is scoped to the module graph
// of the test file it appears in, so tests/scrape.test.ts (which relies on
// real DNS failures against an invalid domain) is unaffected.
//
// vi.mock factories are hoisted above regular `const` declarations, so the
// mock fn has to come from vi.hoisted() to exist by the time the factory runs.
const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn() }));

vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      get: mockGet,
    },
  };
});

function product(id: number): ShopifyProduct {
  return {
    id,
    title: `Product ${id}`,
    body_html: '',
    vendor: '',
    product_type: '',
    tags: '',
    handle: `product-${id}`,
    published_at: null,
    created_at: '',
    updated_at: '',
    options: [],
    variants: [],
    images: [],
    image: null,
  };
}

function page(count: number, startId = 1): { status: number; data: ShopifyProductsResponse } {
  return {
    status: 200,
    data: { products: Array.from({ length: count }, (_, i) => product(startId + i)) },
  };
}

/** Shaped to satisfy axios's real `isAxiosError`, which checks `isAxiosError === true`. */
function axiosError(status: number, message = 'Request failed'): unknown {
  return { isAxiosError: true, message, response: { status, data: null } };
}

describe('pagination truncation', () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  it('treats a 400 after successful pages as truncation, not an error', async () => {
    mockGet
      .mockResolvedValueOnce(page(2)) // full page — pageSize is 2, so pagination continues
      .mockRejectedValueOnce(axiosError(400));

    const result = await scrape({
      urls: 'https://example.com/collections/all',
      options: { respectRobots: false, pageSize: 2, pageDelayMs: 0 },
    });

    expect(result.products).toHaveLength(2);
    expect(result.errors).toHaveLength(0);
    expect(result.pagesFetched).toBe(1);
    expect(result.truncated).toBe(true);
  });

  it('records a 400 on the very first page as a real error, not truncation', async () => {
    mockGet.mockRejectedValueOnce(axiosError(400));

    const result = await scrape({
      urls: 'https://example.com/collections/all',
      options: { respectRobots: false, pageSize: 2 },
    });

    expect(result.products).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.statusCode).toBe(400);
    expect(result.truncated).toBe(false);
  });

  it('is not truncated when a collection ends normally (a short final page)', async () => {
    mockGet.mockResolvedValueOnce(page(1)); // fewer than pageSize -> hasMore becomes false

    const result = await scrape({
      urls: 'https://example.com/collections/all',
      options: { respectRobots: false, pageSize: 2 },
    });

    expect(result.products).toHaveLength(1);
    expect(result.errors).toHaveLength(0);
    expect(result.truncated).toBe(false);
  });

  it('still records a 500 mid-collection as an error, not truncation', async () => {
    vi.useFakeTimers();
    try {
      mockGet
        .mockResolvedValueOnce(page(2))
        .mockRejectedValue(axiosError(500)); // every retry attempt also fails

      const resultPromise = scrape({
        urls: 'https://example.com/collections/all',
        options: { respectRobots: false, pageSize: 2 },
      });

      await vi.runAllTimersAsync();
      const result = await resultPromise;

      expect(result.products).toHaveLength(2);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]?.statusCode).toBe(500);
      expect(result.truncated).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aggregates truncated across multiple URLs — one truncated collection marks the whole result', async () => {
    mockGet
      // First URL: truncates.
      .mockResolvedValueOnce(page(2))
      .mockRejectedValueOnce(axiosError(400))
      // Second URL: ends cleanly.
      .mockResolvedValueOnce(page(1));

    const result = await scrape({
      urls: ['https://example.com/collections/a', 'https://example.com/collections/b'],
      options: { respectRobots: false, pageSize: 2, pageDelayMs: 0, storeDelayMs: 0 },
    });

    expect(result.products).toHaveLength(3);
    expect(result.errors).toHaveLength(0);
    expect(result.truncated).toBe(true);
  });
});
