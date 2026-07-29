/** Represents a product from Shopify's /products.json API */
export interface ShopifyProduct {
  id: number;
  title: string;
  body_html: string;
  product_type: string;
  tags: string | string[];
  variants: ShopifyVariant[];
  images: ShopifyImage[];
  handle: string;
}

export interface ShopifyVariant {
  id: number;
  title: string;
  price: string | null;
  available: boolean;
  inventory_quantity: number | null;
}

export interface ShopifyImage {
  src: string;
}

/** Response from Shopify's /products.json endpoint */
export interface ShopifyProductsResponse {
  products: ShopifyProduct[];
}

/** Options that control how the scraper behaves */
export interface ScraperOptions {
  /** Respect robots.txt before scraping (default: true) */
  respectRobots?: boolean;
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
  /** Optional logger for progress output */
  logger?: Logger;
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
}

export interface ScrapeError {
  /** The URL that caused the error */
  url: string;
  /** Error message */
  message: string;
}
