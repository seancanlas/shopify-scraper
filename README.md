# shopify-scraper

A general-purpose Shopify product scraper. Feed it any Shopify page URL, get back a JSON array of products — no domain knowledge about stores, products, or business logic required.

Built for developers who need raw Shopify product data from any store, for any purpose. The scraper appends `/products.json` to any valid Shopify URL, making it work with homepages, collection pages, search results, and any other page that exposes products via the Shopify Storefront API.

## Installation

```bash
npm install shopify-scraper
```

## Quick Start

### As a library

```typescript
import { scrape } from 'shopify-scraper';

const result = await scrape({
  urls: ['https://<your-store>.myshopify.com/collections/all'],
  options: {
    respectRobots: true,
    includeTerms: ['t-shirt'],
    excludeTerms: ['hockey'],
  },
});

console.log(`Got ${result.productsReturned} products`);
```

### As a CLI

```bash
# Scrape a single collection, print to stdout
shopify-scraper --urls "https://<your-store>.myshopify.com/collections/all"

# Scrape multiple collections, save to file
shopify-scraper --urls "https://<your-store>.myshopify.com/collections/all" --urls "https://<your-store>.myshopify.com/collections/accessories" --output products.json

# Use a config file
shopify-scraper --config scrape-config.json --output products.json

# Filter by terms
shopify-scraper --urls "https://<your-store>.myshopify.com/collections/all" --include "t-shirt" --exclude "hockey"
```

## Configuration

### CLI Arguments

| Argument | Description | Default |
|---|---|---|
| `--urls <url>` | Shopify page URL (repeatable) — any URL that exposes products via `{url}/products.json` | — |
| `--config <file>` | Path to JSON config file | — |
| `--output <file>` | Write JSON output to file | stdout |
| `--no-robots` | Skip robots.txt check | false |
| `--include <term>` | Only include matching products (repeatable) | — |
| `--exclude <term>` | Exclude matching products (repeatable) | — |
| `--page-size <n>` | Products per page | 250 |
| `--page-delay <ms>` | Delay between page requests | 3000 |
| `--store-delay <ms>` | Delay between URL batches | 5000 |
| `--timeout <ms>` | HTTP request timeout | 10000 |
| `--user-agent <string>` | Custom User-Agent header | `shopify-scraper/1.0` |
| `--help` | Show usage | — |
| `--version` | Print version | — |

### JSON Config File

When using `--config`, provide a JSON file with this structure:

```json
{
  "urls": [
    "https://<your-store>.myshopify.com/collections/all"
  ],
  "options": {
    "respectRobots": true,
    "pageDelayMs": 3000,
    "storeDelayMs": 5000,
    "pageSize": 250,
    "timeoutMs": 10000,
    "includeTerms": [],
    "excludeTerms": []
  }
}
```

## Example Config

See [example/config.example.json](example/config.example.json) for a complete example.

## How It Works

1. The scraper takes one or more Shopify page URLs
2. For each URL, it appends `/products.json` and fetches the Shopify Storefront API endpoint
3. It paginates through all results automatically
4. It optionally respects `robots.txt` before scraping each store
5. It optionally filters products by include/exclude terms (matched against title, description, product type, and tags)
6. It returns raw Shopify product objects — the consumer is responsible for any domain-specific processing (card number extraction, mapping to database schemas, etc.)

### Supported URL Patterns

The scraper appends `/products.json` to whatever URL you provide. It works with any Shopify URL that exposes products via this endpoint:

| Pattern | Example URL | Resulting API Call |
|---------|-------------|-------------------|
| **Homepage** | `https://store.com` | `https://store.com/products.json` |
| **All products collection** | `https://store.com/collections/all` | `https://store.com/collections/all/products.json` |
| **Custom collection** | `https://store.com/collections/sale` | `https://store.com/collections/sale/products.json` |
| **Blog post with products** | `https://store.com/blogs/news` | `https://store.com/blogs/news/products.json` |
| **Search results** (product listings) | `https://store.com/search?q=t-shirt` | `https://store.com/search?q=t-shirt/products.json` |

**Key rule:** As long as the URL is a valid Shopify page and the store exposes `{url}/products.json`, the scraper will work. Most standard Shopify storefront URLs follow this pattern.

**URLs to avoid:**
- URLs that redirect away from Shopify (e.g., external landing pages)
- URLs with complex query parameters that break the `/products.json` path
- Non-Shopify domains (the scraper won't work on non-Shopify stores)

## API Reference

### `scrape(config: ScraperConfig): Promise<ScrapeResult>`

The main entry point. Scrapes all provided Shopify collection URLs and returns the results.

### Types

- **`ScraperConfig`** — Input configuration (URLs + options)
- **`ScrapeResult`** — Output result (products + stats + errors)
- **`ScraperOptions`** — Behavioural options (delays, filtering, robots.txt, etc.)
- **`ShopifyProduct`** — Raw Shopify product object (identity of the Shopify API)

## License

MIT
