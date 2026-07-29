# shopify-scraper

A general-purpose Shopify product scraper. Feed it collection URLs and get back a JSON array of products — no domain knowledge about stores, products, or business logic required.

Built for developers who need raw Shopify product data from any store, for any purpose.

## Installation

```bash
npm install shopify-scraper
```

## Quick Start

### As a library

```typescript
import { scrape } from 'shopify-scraper';

const result = await scrape({
  urls: ['https://mystore.com/collections/all'],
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
shopify-scraper --urls "https://mystore.com/collections/all"

# Scrape multiple collections, save to file
shopify-scraper --urls "https://mystore.com/collections/all" --urls "https://mystore.com/collections/accessories" --output products.json

# Use a config file
shopify-scraper --config scrape-config.json --output products.json

# Filter by terms
shopify-scraper --urls "https://mystore.com/collections/all" --include "t-shirt" --exclude "hockey"
```

## Configuration

### CLI Arguments

| Argument | Description | Default |
|---|---|---|
| `--urls <url>` | Shopify collection URL (repeatable) | — |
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
    "https://mystore.com/collections/all"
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

1. The scraper takes one or more Shopify collection URLs
2. For each URL, it fetches `{url}/products.json` (the Shopify Storefront API endpoint)
3. It paginates through all results automatically
4. It optionally respects `robots.txt` before scraping each store
5. It optionally filters products by include/exclude terms (matched against title, description, product type, and tags)
6. It returns raw Shopify product objects — the consumer is responsible for any domain-specific processing (card number extraction, mapping to database schemas, etc.)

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
