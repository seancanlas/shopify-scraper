import axios, { isAxiosError, AxiosError } from 'axios';
import type {
  ScraperConfig,
  ScraperOptions,
  ScrapeResult,
  ScrapeError,
  ShopifyProduct,
  ShopifyProductsResponse,
} from './types.js';
import { canFetchAsync } from './robots.js';
import { filterProducts } from './filter.js';
import { createLogger } from './logger.js';
import { isPrivateIp } from './types.js';

// Internal options type - all required except signal which can be undefined
interface InternalOptions extends Omit<Required<ScraperOptions>, 'signal'> {
  signal?: AbortSignal;
}

const DEFAULT_USER_AGENT = 'shopify-scraper/1.0';
const DEFAULT_PAGE_SIZE = 250;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_PAGE_DELAY_MS = 3_000;
const DEFAULT_STORE_DELAY_MS = 5_000;
const DEFAULT_MAX_CONTENT_LENGTH = 10_000_000; // 10MB
const DEFAULT_MAX_REDIRECTS = 10;
const DEFAULT_CONCURRENCY = 1;

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);
const RETRYABLE_ERROR_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED']);
const MAX_RETRIES = 3;
const BASE_RETRY_DELAY_MS = 1_000;

/**
 * Validates a URL and extracts its origin, with SSRF protection.
 * Throws on invalid URLs or private IP addresses.
 */
function getOrigin(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }
  const hostname = parsed.hostname;
  // Block private IPs
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname) && isPrivateIp(hostname)) {
    throw new Error(`Access to private IP address blocked: ${hostname}`);
  }
  // Block localhost and metadata endpoints
  if (hostname === 'localhost' || hostname === 'metadata' || hostname === 'metadata.google.internal') {
    throw new Error(`Access to reserved hostname blocked: ${hostname}`);
  }
  return parsed.origin;
}

/**
 * Determines if an error is retryable.
 */
function isRetryableError(err: unknown): boolean {
  if (isAxiosError(err)) {
    if (err.response?.status && RETRYABLE_STATUS_CODES.has(err.response.status)) return true;
    if (err.code && RETRYABLE_ERROR_CODES.has(err.code)) return true;
  }
  return false;
}

/**
 * Calculates exponential backoff delay with jitter.
 */
function getRetryDelay(attempt: number): number {
  const delay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt);
  const jitter = Math.random() * 0.3 * delay; // 0-30% jitter
  return Math.floor(delay + jitter);
}

/**
 * Executes an async function with retry logic for transient errors.
 */
async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxRetries?: number; onRetry?: (err: unknown, attempt: number) => void },
  signal?: AbortSignal,
): Promise<T> {
  const maxRetries = options.maxRetries ?? MAX_RETRIES;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isRetryableError(err)) {
        const delay = getRetryDelay(attempt);
        if (options.onRetry) {
          options.onRetry(err, attempt + 1);
        }
        await delayMs(delay, signal);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

/**
 * Promisified sleep with abort signal support.
 */
function delayMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => {
        clearTimeout(timeout);
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
    }
  });
}

/**
 * Scrapes a single Shopify collection URL and returns all products.
 */
async function scrapeCollection(
  collectionUrl: string,
  options: InternalOptions,
  urlErrors: ScrapeError[],
): Promise<{ products: ShopifyProduct[]; pagesFetched: number; truncated: boolean }> {
  const products: ShopifyProduct[] = [];
  let page = 1;
  let hasMore = true;
  let pagesFetched = 0;
  let truncated = false;
  const baseUrl = collectionUrl.replace(/\/+$/, '');
  const productsBaseUrl = `${baseUrl}/products.json`;

  options.logger.log(`Scraping: ${baseUrl}`);

  // Check robots.txt if configured
  if (options.respectRobots) {
    const origin = getOrigin(baseUrl);
    options.logger.log(`Checking robots.txt for ${origin}...`);
    const allowed = await canFetchAsync(
      origin,
      '/products.json',
      options.userAgent,
      options.timeoutMs,
      options.onRobotsError,
      options.logger,
    );
    if (!allowed) {
      options.logger.warn(`Skipping ${baseUrl}: products.json disallowed by robots.txt`);
      return { products: [], pagesFetched: 0, truncated: false };
    }
    options.logger.log(`robots.txt allows scraping`);
  }

  while (hasMore) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const url = `${productsBaseUrl}?limit=${options.pageSize}&page=${page}`;

    try {
      const response = await withRetry(
        () => axios.get<ShopifyProductsResponse>(url, {
          timeout: options.timeoutMs,
          headers: { 'User-Agent': options.userAgent },
          maxRedirects: options.maxRedirects,
          maxContentLength: options.maxContentLength,
          ...(options.signal ? { signal: options.signal } : {}),
        }),
        {
          maxRetries: MAX_RETRIES,
          onRetry: (err, attempt) => {
            const msg = isAxiosError(err) ? err.message : String(err);
            options.logger.warn(`Retry ${attempt}/${MAX_RETRIES} for ${url}: ${msg}`);
          },
        },
        options.signal,
      );

      if (response.status === 404) {
        options.logger.log(`Page ${page} returned 404, stopping pagination`);
        break;
      }

      const batch = response.data?.products ?? [];

      if (batch.length === 0) {
        options.logger.log(`Page ${page} empty, stopping pagination`);
        break;
      }

      products.push(...batch);
      pagesFetched++;
      options.logger.log(`Page ${page}: fetched ${batch.length} products (total so far: ${products.length})`);

      if (batch.length < options.pageSize) {
        hasMore = false;
      } else {
        page++;
        if (hasMore) {
          options.logger.log(`Waiting ${options.pageDelayMs / 1000}s before next page...`);
          await delayMs(options.pageDelayMs, options.signal);
        }
      }
    } catch (err: unknown) {
      const axiosErr = isAxiosError(err) ? err : null;

      // Shopify caps pagination on the public products.json endpoint: asking
      // for a page past the end answers 400 rather than an empty array. Once
      // at least one page has come back, that 400 marks the end of what this
      // endpoint will hand over, not a failure — recording it as an error
      // would flag every large collection as broken on an otherwise clean
      // scrape. A 400 on the very first page is still a real error (a bad
      // URL, a malformed request) and is recorded as one.
      if (axiosErr?.response?.status === 400 && pagesFetched > 0) {
        truncated = true;
        options.logger.warn(
          `Page ${page} of ${baseUrl} returned 400 after ${pagesFetched} page(s); ` +
          `treating as the end of what this endpoint will return. Products beyond ` +
          `this point, if any, were not fetched.`,
        );
        break;
      }

      const message = axiosErr?.message ?? (err instanceof Error ? err.message : String(err));
      const scrapeError: ScrapeError = {
        url,
        message,
        statusCode: axiosErr?.response?.status,
        code: axiosErr?.code,
        responseData: axiosErr?.response?.data,
      };
      urlErrors.push(scrapeError);
      options.logger.error(`Error fetching page ${page} of ${baseUrl}: ${message}`);
      break;
    }
  }

  return { products, pagesFetched, truncated };
}

/**
 * Scrapes one or more Shopify collection URLs and returns all matching products.
 */
export async function scrape(config: ScraperConfig): Promise<ScrapeResult> {
  const urls = Array.isArray(config.urls) ? config.urls : [config.urls];

  if (urls.length === 0) {
    throw new Error('No URLs provided');
  }

  // Validate all URLs upfront
  for (const url of urls) {
    try {
      new URL(url);
    } catch {
      throw new Error(`Invalid URL: ${url}`);
    }
  }

  const options = {
    respectRobots: config.options?.respectRobots ?? true,
    // Retained only because `InternalOptions` requires every `ScraperOptions`
    // key. Nothing reads it — `onRobotsError` below is what reaches the fetch.
    failOnRobotsError: config.options?.failOnRobotsError ?? false,
    // `onRobotsError` supersedes the older boolean, which only ever expressed
    // throw-vs-deny and had no way to ask for fail-open.
    onRobotsError:
      config.options?.onRobotsError ??
      (config.options?.failOnRobotsError ? 'throw' : 'deny'),
    userAgent: config.options?.userAgent ?? DEFAULT_USER_AGENT,
    pageDelayMs: config.options?.pageDelayMs ?? DEFAULT_PAGE_DELAY_MS,
    storeDelayMs: config.options?.storeDelayMs ?? DEFAULT_STORE_DELAY_MS,
    includeTerms: config.options?.includeTerms ?? [],
    excludeTerms: config.options?.excludeTerms ?? [],
    pageSize: Math.min(config.options?.pageSize ?? DEFAULT_PAGE_SIZE, 250),
    timeoutMs: config.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxContentLength: config.options?.maxContentLength ?? DEFAULT_MAX_CONTENT_LENGTH,
    maxRedirects: config.options?.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    concurrency: config.options?.concurrency ?? DEFAULT_CONCURRENCY,
    logger: config.options?.logger ?? createLogger(),
    signal: config.options?.signal,
  };

  const allProducts: ShopifyProduct[] = [];
  const errors: ScrapeError[] = [];
  let totalPagesFetched = 0;
  // True if any URL was cut off at Shopify's pagination ceiling. The overall
  // result is only as complete as its least complete collection, so this is
  // an OR across every URL scraped, not just the last one.
  let anyTruncated = false;

  // Process URLs with optional concurrency
  if (options.concurrency > 1 && urls.length > 1) {
    const concurrency = Math.min(options.concurrency, urls.length);
    const queue = [...urls];

    // A fixed pool of workers draining a shared queue. Every worker promise is
    // handed to Promise.all, which subscribes to all of them up front — so a
    // rejection from one (an aborted signal, or `onRobotsError: 'throw'`) is
    // always observed rather than surfacing as an unhandled rejection.
    const worker = async (): Promise<void> => {
      while (queue.length > 0) {
        const url = queue.shift()!;
        options.logger.log(`Processing URL: ${url}`);
        const { products, pagesFetched, truncated } = await scrapeCollection(url, options, errors);
        allProducts.push(...products);
        totalPagesFetched += pagesFetched;
        anyTruncated = anyTruncated || truncated;
        if (options.storeDelayMs > 0 && queue.length > 0) {
          options.logger.log(`Waiting ${options.storeDelayMs / 1000}s before next URL batch...`);
          await delayMs(options.storeDelayMs, options.signal);
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  } else {
    // Sequential processing (original behavior)
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i]!;
      options.logger.log(`Processing URL ${i + 1} of ${urls.length}: ${url}`);

      const { products, pagesFetched, truncated } = await scrapeCollection(url, options, errors);
      allProducts.push(...products);
      totalPagesFetched += pagesFetched;
      anyTruncated = anyTruncated || truncated;

      if (i < urls.length - 1) {
        options.logger.log(`Waiting ${options.storeDelayMs / 1000}s before next URL batch...`);
        await delayMs(options.storeDelayMs, options.signal);
      }
    }
  }

  // Apply term-based filtering
  const { products: filteredProducts, filteredCount } = filterProducts(
    allProducts,
    options.includeTerms,
    options.excludeTerms,
  );

  const result: ScrapeResult = {
    products: filteredProducts,
    pagesFetched: totalPagesFetched,
    productsReturned: filteredProducts.length,
    productsFiltered: filteredCount,
    errors,
    truncated: anyTruncated,
  };

  options.logger.log(
    `Scrape complete: ${result.productsReturned} products returned, ` +
    `${result.productsFiltered} filtered, ${result.pagesFetched} pages, ` +
    `${result.errors.length} errors` +
    (result.truncated ? ' (truncated: hit the provider page limit)' : ''),
  );

  return result;
}
