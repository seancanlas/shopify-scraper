// Re-export everything for consumers who import from the package root
export { scrape } from './scrape.js';
export type {
  ShopifyProduct,
  ShopifyOption,
  ShopifyVariant,
  ShopifyImage,
  ShopifyProductsResponse,
  ScraperConfig,
  ScraperOptions,
  ScrapeResult,
  ScrapeError,
  Logger,
  RobotsErrorPolicy,
} from './types.js';
export { filterProducts } from './filter.js';
export { canFetch, canFetchAsync } from './robots.js';
export { createLogger, defaultLogger } from './logger.js';
