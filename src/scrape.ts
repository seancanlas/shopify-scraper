import axios from 'axios';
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

const DEFAULT_USER_AGENT = 'shopify-scraper/1.0';
const DEFAULT_PAGE_SIZE = 250;
const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_PAGE_DELAY_MS = 3000;
const DEFAULT_STORE_DELAY_MS = 5000;

/**
 * Scrapes a single Shopify collection URL and returns all products.
 *
 * Fetches `{url}/products.json?limit=N&page=M`, paginating until no more
 * products are returned. Respects robots.txt, applies term filtering, and
 * logs progress when a logger is provided.
 */
async function scrapeCollection(
  collectionUrl: string,
  options: Required<ScraperOptions>,
  urlErrors: ScrapeError[],
): Promise<{ products: ShopifyProduct[]; pagesFetched: number }> {
  const products: ShopifyProduct[] = [];
  let page = 1;
  let hasMore = true;
  let pagesFetched = 0;
  const baseUrl = collectionUrl.replace(/\/+$/, '');
  const productsBaseUrl = `${baseUrl}/products.json`;

  options.logger.log(`Scraping: ${baseUrl}`);

  // Check robots.txt if configured
  if (options.respectRobots) {
    const origin = getOrigin(baseUrl);
    options.logger.log(`Checking robots.txt for ${origin}...`);
    const allowed = await canFetchAsync(origin, '/products.json', options.userAgent, options.timeoutMs);
    if (!allowed) {
      options.logger.warn(`Skipping ${baseUrl}: products.json disallowed by robots.txt`);
      return { products: [], pagesFetched: 0 };
    }
    options.logger.log(`robots.txt allows scraping`);
  }

  while (hasMore) {
    const url = `${productsBaseUrl}?limit=${options.pageSize}&page=${page}`;

    try {
      const response = await axios.get<ShopifyProductsResponse>(url, {
        timeout: options.timeoutMs,
        headers: { 'User-Agent': options.userAgent },
      });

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
          await delay(options.pageDelayMs);
        }
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      urlErrors.push({ url, message });
      options.logger.error(`Error fetching page ${page} of ${baseUrl}: ${message}`);
      break;
    }
  }

  return { products, pagesFetched };
}

/**
 * Extracts the origin (scheme + host) from a full URL string.
 */
function getOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    // If URL parsing fails, strip everything after the third slash
    const parts = url.split('/');
    return `${parts[0]}//${parts[2]}`;
  }
}

/**
 * Promisified sleep.
 */
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Scrapes one or more Shopify collection URLs and returns all matching products.
 *
 * Each URL is expected to be a Shopify collection URL (e.g.
 * `https://mystore.com/collections/all`). The scraper appends
 * `/products.json` to fetch the Shopify API endpoint.
 *
 * The scraper handles pagination automatically, respects robots.txt (when
 * configured), and applies term-based filtering on title, description,
 * product type, and tags.
 *
 * @param config - Scraping configuration
 * @returns ScrapeResult containing products, stats, and any non-fatal errors
 */
export async function scrape(config: ScraperConfig): Promise<ScrapeResult> {
  const urls = Array.isArray(config.urls) ? config.urls : [config.urls];

  if (urls.length === 0) {
    throw new Error('No URLs provided');
  }

  const options: Required<ScraperOptions> = {
    respectRobots: config.options?.respectRobots ?? true,
    userAgent: config.options?.userAgent ?? DEFAULT_USER_AGENT,
    pageDelayMs: config.options?.pageDelayMs ?? DEFAULT_PAGE_DELAY_MS,
    storeDelayMs: config.options?.storeDelayMs ?? DEFAULT_STORE_DELAY_MS,
    includeTerms: config.options?.includeTerms ?? [],
    excludeTerms: config.options?.excludeTerms ?? [],
    pageSize: config.options?.pageSize ?? DEFAULT_PAGE_SIZE,
    timeoutMs: config.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    logger: config.options?.logger ?? createLogger(),
  };

  const allProducts: ShopifyProduct[] = [];
  const errors: ScrapeError[] = [];
  let totalPagesFetched = 0;

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]!;
    options.logger.log(`Processing URL ${i + 1} of ${urls.length}: ${url}`);

    const { products, pagesFetched } = await scrapeCollection(url, options, errors);
    allProducts.push(...products);
    totalPagesFetched += pagesFetched;

    if (i < urls.length - 1) {
      options.logger.log(`Waiting ${options.storeDelayMs / 1000}s before next URL batch...`);
      await delay(options.storeDelayMs);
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
  };

  options.logger.log(
    `Scrape complete: ${result.productsReturned} products returned, ` +
    `${result.productsFiltered} filtered, ${result.pagesFetched} pages, ` +
    `${result.errors.length} errors`,
  );

  return result;
}
