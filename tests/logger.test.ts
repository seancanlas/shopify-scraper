import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createLogger, defaultLogger } from '../src/logger.js';

describe('createLogger', () => {
  it('defaults to stderr output when no overrides provided', () => {
    const logger = createLogger();
    expect(typeof logger.log).toBe('function');
    expect(typeof logger.warn).toBe('function');
    expect(typeof logger.error).toBe('function');
  });

  it('uses override functions when provided', () => {
    const log = vi.fn();
    const warn = vi.fn();
    const error = vi.fn();
    const logger = createLogger({ log, warn, error });

    logger.log('test');
    logger.warn('test');
    logger.error('test');

    expect(log).toHaveBeenCalledWith('test');
    expect(warn).toHaveBeenCalledWith('test');
    expect(error).toHaveBeenCalledWith('test');
  });

  it('mixes overrides and defaults', () => {
    const log = vi.fn();
    const logger = createLogger({ log });

    logger.log('test');
    logger.warn('test');
    logger.error('test');

    expect(log).toHaveBeenCalled();
    expect(defaultLogger.warn).toBeDefined();
    expect(defaultLogger.error).toBeDefined();
  });
});
