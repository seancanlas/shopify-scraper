/** Represents a product from Shopify's /products.json API */
export interface ShopifyProduct {
  id: number;
  title: string;
  body_html: string;
  vendor: string;
  product_type: string;
  tags: string | string[];
  handle: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  options: ShopifyOption[];
  variants: ShopifyVariant[];
  images: ShopifyImage[];
  image: ShopifyImage | null;
}

/** Product option (e.g., Size, Color) with its values */
export interface ShopifyOption {
  id: number;
  product_id: number;
  name: string;
  position: number;
  values: string[];
}

export interface ShopifyVariant {
  id: number;
  title: string;
  option1: string | null;
  option2: string | null;
  option3: string | null;
  sku: string;
  price: string;
  compare_at_price: string | null;
  available: boolean;
  requires_shipping: boolean;
  taxable: boolean;
  grams: number;
  position: number;
  product_id: number;
  inventory_item_id: number;
  inventory_management: string | null;
  created_at: string;
  updated_at: string;
  featured_image: ShopifyImage | null;
}

export interface ShopifyImage {
  id: number;
  product_id: number;
  position: number;
  created_at: string;
  updated_at: string;
  variant_ids: number[];
  src: string;
  width: number;
  height: number;
}

/** Response from Shopify's /products.json endpoint */
export interface ShopifyProductsResponse {
  products: ShopifyProduct[];
}

/**
 * What to do when the robots policy cannot be determined — an auth failure, a
 * rate limit, a server error, or an unreachable host.
 *
 * - `'deny'` (default) fails closed: a transient 502 is not permission to crawl
 *   a site that may well disallow it.
 * - `'allow'` fails open. Choose this when a flaky robots.txt fetch silently
 *   dropping a target is worse than the occasional over-fetch — for example a
 *   recurring job that would treat a skipped site's records as deleted. Note
 *   that "indeterminate" also covers 401, 403, and 429: opting in means
 *   crawling through an access denial or a server asking you to slow down, not
 *   just through a 502.
 * - `'throw'` re-raises, leaving the decision to the caller.
 *
 * This governs *indeterminate* outcomes only. A genuine "no robots.txt" (404
 * and friends) always allows everything, and a policy that parses is always
 * obeyed.
 */
export type RobotsErrorPolicy = 'allow' | 'deny' | 'throw';

/** Options that control how the scraper behaves */
export interface ScraperOptions {
  /** Respect robots.txt before scraping (default: true) */
  respectRobots?: boolean;
  /** @deprecated Use `onRobotsError: 'throw'` instead. */
  failOnRobotsError?: boolean;
  /**
   * How to resolve an indeterminate robots.txt fetch (default: `'deny'`).
   * Takes precedence over `failOnRobotsError`.
   */
  onRobotsError?: RobotsErrorPolicy;
  /** Custom User-Agent header sent with every request */
  userAgent?: string;
  /** Delay in milliseconds between page requests (default: 3000) */
  pageDelayMs?: number;
  /** Delay in milliseconds between different URL batches (default: 5000) */
  storeDelayMs?: number;
  /** Terms that must be present in a product for it to be included */
  includeTerms?: string[];
  /** Terms that, if present in a product, cause it to be excluded */
  excludeTerms?: string[];
  /** Products per page; Shopify caps this at 250 (default: 250) */
  pageSize?: number;
  /** HTTP request timeout in milliseconds (default: 10000) */
  timeoutMs?: number;
  /** Maximum response body size in bytes (default: 10MB) */
  maxContentLength?: number;
  /** Maximum number of redirects to follow (default: 10) */
  maxRedirects?: number;
  /** Optional logger for progress output */
  logger?: Logger;
  /** Number of concurrent URL batches to scrape (default: 1) */
  concurrency?: number;
  /** AbortSignal for cancellation */
  signal?: AbortSignal;
}

/** Simple logger interface used throughout the scraper */
export interface Logger {
  log: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

/** Configuration for scraping one or more Shopify collection URLs */
export interface ScraperConfig {
  /** Shopify collection URLs to scrape */
  urls: string | string[];
  /** Scraper behaviour options */
  options?: ScraperOptions;
}

/** Result of a scrape operation */
export interface ScrapeResult {
  /** All products that passed filtering */
  products: ShopifyProduct[];
  /** Total number of pages fetched across all URLs */
  pagesFetched: number;
  /** Number of products in the returned array */
  productsReturned: number;
  /** Number of products removed by filtering */
  productsFiltered: number;
  /** Any errors encountered during scraping (non-fatal) */
  errors: ScrapeError[];
  /**
   * True when pagination stopped at Shopify's page-count ceiling on the
   * public products.json endpoint (currently page 100, 25,000 products at
   * the max page size) rather than at the actual end of a collection. The
   * product list is then a prefix, not the whole collection — callers that
   * delete records absent from a scrape result must not treat a truncated
   * result as authoritative for what still exists.
   */
  truncated: boolean;
}

export interface ScrapeError {
  /** The URL that caused the error */
  url: string;
  /** Error message */
  message: string;
  /** HTTP status code if available */
  statusCode?: number;
  /** Axios error code (e.g., ECONNREFUSED, ETIMEDOUT) */
  code?: string;
  /** Response data if available */
  responseData?: unknown;
}

/** Private IP ranges to block for SSRF protection */
export const PRIVATE_IP_RANGES: Array<{ start: number; end: number }> = [
  { start: ipToInt('10.0.0.0'), end: ipToInt('10.255.255.255') },           // 10.0.0.0/8
  { start: ipToInt('172.16.0.0'), end: ipToInt('172.31.255.255') },         // 172.16.0.0/12
  { start: ipToInt('192.168.0.0'), end: ipToInt('192.168.255.255') },       // 192.168.0.0/16
  { start: ipToInt('169.254.0.0'), end: ipToInt('169.254.255.255') },       // 169.254.0.0/16 (link-local)
  { start: ipToInt('127.0.0.0'), end: ipToInt('127.255.255.255') },         // 127.0.0.0/8 (loopback)
  { start: ipToInt('0.0.0.0'), end: ipToInt('0.255.255.255') },             // 0.0.0.0/8
];

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
}

export function isPrivateIp(hostname: string): boolean {
  const ip = hostname.split(':')[0]; // Remove port if present
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false;
  const intIp = ipToInt(ip);
  return PRIVATE_IP_RANGES.some(range => intIp >= range.start && intIp <= range.end);
}
