import type { Logger } from './types.js';

/** Default implementation of Logger that writes to stderr */
const defaultLogger: Logger = {
  log: (...args: unknown[]) => {
    process.stderr.write(`[${new Date().toISOString()}] ${args.map(a => String(a)).join(' ')}\n`);
  },
  warn: (...args: unknown[]) => {
    process.stderr.write(`[${new Date().toISOString()}] WARN ${args.map(a => String(a)).join(' ')}\n`);
  },
  error: (...args: unknown[]) => {
    process.stderr.write(`[${new Date().toISOString()}] ERROR ${args.map(a => String(a)).join(' ')}\n`);
  },
};

/**
 * Returns a Logger instance backed by the provided callbacks.
 * Falls back to stderr output for any missing callback.
 */
export function createLogger(overrides?: Partial<Logger>): Logger {
  return {
    log: overrides?.log ?? defaultLogger.log,
    warn: overrides?.warn ?? defaultLogger.warn,
    error: overrides?.error ?? defaultLogger.error,
  };
}

export { defaultLogger };
