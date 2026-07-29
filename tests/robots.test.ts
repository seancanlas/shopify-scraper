import { describe, it, expect, vi, beforeEach } from 'vitest';
import { canFetch, canFetchAsync } from '../src/robots.js';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
  },
}));

describe('canFetch', () => {
  it('returns true when robotsTxt is empty', () => {
    expect(canFetch('', 'my-bot', '/products.json')).toBe(true);
  });

  it('returns true when robotsTxt is null', () => {
    expect(canFetch(null, 'my-bot', '/products.json')).toBe(true);
  });

  it('returns true when path is not disallowed', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'my-bot', '/products.json')).toBe(true);
  });

  it('returns false when path is disallowed', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /products.json\n';
    expect(canFetch(robotsTxt, 'my-bot', '/products.json')).toBe(false);
  });

  it('returns false when root is disallowed', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /\n';
    expect(canFetch(robotsTxt, 'my-bot', '/products.json')).toBe(false);
  });

  it('respects user-agent specific rules', () => {
    const robotsTxt = 'User-agent: my-bot\nDisallow: /private/\n\nUser-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'my-bot', '/private/page')).toBe(false);
    expect(canFetch(robotsTxt, 'my-bot', '/public/page')).toBe(true);
  });

  it('falls back to wildcard rules when no specific user-agent rules exist', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'some-bot', '/admin/page')).toBe(false);
    expect(canFetch(robotsTxt, 'some-bot', '/public/page')).toBe(true);
  });

  it('returns true for paths that only partially match a disallowed prefix', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /admin/\n';
    expect(canFetch(robotsTxt, 'my-bot', '/admin')).toBe(true);
    expect(canFetch(robotsTxt, 'my-bot', '/admin/settings')).toBe(false);
  });
});

describe('canFetchAsync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns true when robots.txt cannot be fetched (network error)', async () => {
    const axios = await import('axios');
    axios.default.get.mockRejectedValue(new Error('ENOTFOUND'));
    const result = await canFetchAsync('https://nonexistent-domain.local', '/products.json', 'my-bot', 100);
    expect(result).toBe(true);
  });

  it('returns false when robots.txt disallows the path', async () => {
    const axios = await import('axios');
    axios.default.get.mockResolvedValue({ data: 'User-agent: *\nDisallow: /products.json' });
    const result = await canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000);
    expect(result).toBe(false);
  });

  it('returns true when robots.txt allows the path', async () => {
    const axios = await import('axios');
    axios.default.get.mockResolvedValue({ data: 'User-agent: *\nDisallow: /admin/' });
    const result = await canFetchAsync('https://example.com', '/products.json', 'my-bot', 5000);
    expect(result).toBe(true);
  });
});
