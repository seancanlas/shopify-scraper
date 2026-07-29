#!/usr/bin/env node

import { scrape } from './scrape.js';
import { createLogger } from './logger.js';
import * as fs from 'node:fs';
import * as path from 'node:path';

function printUsage(): void {
  console.log(`
shopify-scraper - Scrape products from any Shopify store

Usage:
  shopify-scraper --urls <url1> [--urls <url2> ...]
  shopify-scraper --config <config.json>

Options:
  --urls <url>              Shopify collection URL (can be specified multiple times)
  --config <file>           Path to JSON config file
  --output <file>           Write JSON output to this file instead of stdout
  --no-robots               Skip robots.txt check
  --fail-on-robots-error    Throw on robots.txt fetch errors (non-404) instead of failing open
  --include <term>          Only include products matching this term (can be specified multiple times)
  --exclude <term>          Exclude products matching this term (can be specified multiple times)
  --page-size <n>           Products per page (default: 250, max: 250)
  --page-delay <ms>         Delay between page requests (default: 3000)
  --store-delay <ms>        Delay between URL batches (default: 5000)
  --timeout <ms>            HTTP request timeout (default: 10000)
  --max-content-length <b>  Maximum response body size in bytes (default: 10485760)
  --max-redirects <n>       Maximum redirects to follow (default: 10)
  --concurrency <n>         Concurrent URL batches to scrape (default: 1)
  --user-agent <string>     Custom User-Agent header (default: shopify-scraper/1.0)
  --help                    Show this help message
  --version                 Print version

Examples:
  shopify-scraper --urls "https://store.com/collections/all"
  shopify-scraper --urls "https://store.com/collections/all" --output products.json
  shopify-scraper --config scrape-config.json --output products.json
  shopify-scraper --urls "https://store.com/collections/all" --include "t-shirt" --exclude "hockey"
  shopify-scraper --urls "https://store.com/collections/all" --concurrency 3
`);
}

interface CliArgs {
  help?: boolean;
  version?: boolean;
  urls?: string[];
  config?: string;
  output?: string;
  noRobots?: boolean;
  failOnRobotsError?: boolean;
  include?: string[];
  exclude?: string[];
  pageSize?: number;
  pageDelay?: number;
  storeDelay?: number;
  timeout?: number;
  maxContentLength?: number;
  maxRedirects?: number;
  concurrency?: number;
  userAgent?: string;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;

    switch (arg) {
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--version':
      case '-v':
        args.version = true;
        break;
      case '--urls':
        args.urls = [...(args.urls ?? []), argv[++i]!];
        break;
      case '--include':
        args.include = [...(args.include ?? []), argv[++i]!];
        break;
      case '--exclude':
        args.exclude = [...(args.exclude ?? []), argv[++i]!];
        break;
      case '--config':
        args.config = argv[++i];
        break;
      case '--output':
        args.output = argv[++i];
        break;
      case '--no-robots':
        args.noRobots = true;
        break;
      case '--fail-on-robots-error':
        args.failOnRobotsError = true;
        break;
      case '--page-size':
        args.pageSize = parseInt(argv[++i]!, 10);
        break;
      case '--page-delay':
        args.pageDelay = parseInt(argv[++i]!, 10);
        break;
      case '--store-delay':
        args.storeDelay = parseInt(argv[++i]!, 10);
        break;
      case '--timeout':
        args.timeout = parseInt(argv[++i]!, 10);
        break;
      case '--max-content-length':
        args.maxContentLength = parseInt(argv[++i]!, 10);
        break;
      case '--max-redirects':
        args.maxRedirects = parseInt(argv[++i]!, 10);
        break;
      case '--concurrency':
        args.concurrency = parseInt(argv[++i]!, 10);
        break;
      case '--user-agent':
        args.userAgent = argv[++i];
        break;
      default:
        console.error(`Unknown argument: ${arg}`);
        printUsage();
        process.exit(1);
    }
  }

  return args;
}

function sanitizeUserAgent(ua: string): string {
  // Remove newlines and limit length to prevent header injection
  return ua.replace(/[\r\n]/g, '').slice(0, 200);
}

function validateUrl(url: string): void {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Protocol must be http or https');
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid URL: ${url} (${msg})`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printUsage();
    process.exit(0);
  }

  if (args.version) {
    const pkgUrl = new URL('../../package.json', import.meta.url);
    const pkg = JSON.parse(fs.readFileSync(pkgUrl, 'utf-8'));
    console.log(pkg.version);
    process.exit(0);
  }

  // Build ScraperConfig
  let urls: string[] | undefined;
  let rawOptions: Record<string, unknown> = {};

  if (args.config) {
    const configPath = path.resolve(args.config);
    let configFile: Record<string, unknown>;
    try {
      configFile = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Record<string, unknown>;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Error reading config file: ${message}`);
      process.exit(1);
    }
    urls = configFile.urls as string[] | undefined;
    rawOptions = (configFile.options ?? {}) as Record<string, unknown>;
  } else {
    urls = args.urls;
  }

  if (!urls || urls.length === 0) {
    console.error('Error: No URLs provided. Use --urls or --config.');
    printUsage();
    process.exit(1);
  }

  // Validate URLs early
  for (const url of urls) {
    try {
      validateUrl(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Error: ${msg}`);
      process.exit(1);
    }
  }

  const userAgent = sanitizeUserAgent(
    (args.userAgent ?? rawOptions.userAgent as string | undefined) ?? 'shopify-scraper/1.0'
  );

  const options = {
    respectRobots: args.noRobots ? false : (rawOptions.respectRobots as boolean | undefined ?? true),
    failOnRobotsError: args.failOnRobotsError ?? (rawOptions.failOnRobotsError as boolean | undefined ?? false),
    userAgent,
    pageDelayMs: (args.pageDelay ?? rawOptions.pageDelayMs as number | undefined) ?? 3000,
    storeDelayMs: (args.storeDelay ?? rawOptions.storeDelayMs as number | undefined) ?? 5000,
    pageSize: Math.min((args.pageSize ?? rawOptions.pageSize as number | undefined) ?? 250, 250),
    timeoutMs: (args.timeout ?? rawOptions.timeoutMs as number | undefined) ?? 10000,
    maxContentLength: (args.maxContentLength ?? rawOptions.maxContentLength as number | undefined) ?? 10_000_000,
    maxRedirects: (args.maxRedirects ?? rawOptions.maxRedirects as number | undefined) ?? 10,
    concurrency: (args.concurrency ?? rawOptions.concurrency as number | undefined) ?? 1,
    includeTerms: (args.include as string[] | undefined) ?? (rawOptions.includeTerms as string[] | undefined) ?? [],
    excludeTerms: (args.exclude as string[] | undefined) ?? (rawOptions.excludeTerms as string[] | undefined) ?? [],
    logger: createLogger(),
  };

  const config = { urls: urls!, options };

  try {
    const result = await scrape(config);

    const output = JSON.stringify(result.products, null, 2);

    if (args.output) {
      const outputPath = path.resolve(args.output);
      fs.writeFileSync(outputPath, output, 'utf-8');
      console.error(`Wrote ${result.productsReturned} products to ${args.output}`);
    } else {
      console.log(output);
    }

    // Exit with error code if there were non-fatal errors during scraping
    if (result.errors.length > 0) {
      process.exitCode = 2;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Scrape failed: ${message}`);
    process.exit(1);
  }
}

main();