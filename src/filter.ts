import type { ShopifyProduct } from './types.js';

/**
 * Checks whether a product matches at least one term in the provided list.
 * Matches against title, description (text-stripped from HTML), product_type, and tags.
 */
function matchesAnyTerm(product: ShopifyProduct, terms: string[]): boolean {
  const fields = [
    product.title ?? '',
    stripHtml(product.body_html ?? ''),
    product.product_type ?? '',
    Array.isArray(product.tags) ? product.tags.join(' ') : (product.tags ?? ''),
  ].join(' ')
    .toLowerCase();

  return terms.some(term => fields.includes(term.toLowerCase()));
}

/**
 * Strips HTML tags from a string, leaving only text content.
 */
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/**
 * Filters a list of products by include/exclude terms.
 *
 * - If `includeTerms` is provided, only products matching at least one term are kept.
 * - If `excludeTerms` is provided, products matching any term are removed.
 * - If both are provided, a product must pass both checks to be included.
 * - If neither is provided, all products are returned unchanged.
 */
export function filterProducts(
  products: ShopifyProduct[],
  includeTerms: string[] | undefined,
  excludeTerms: string[] | undefined,
): { products: ShopifyProduct[]; filteredCount: number } {
  if (!includeTerms || includeTerms.length === 0) {
    if (!excludeTerms || excludeTerms.length === 0) {
      return { products, filteredCount: 0 };
    }
    // Exclude-only path
    const filtered = products.filter(p => !matchesAnyTerm(p, excludeTerms));
    return { products: filtered, filteredCount: products.length - filtered.length };
  }

  // Include terms (optionally also with exclude terms)
  const result = products.filter(p => {
    const includes = matchesAnyTerm(p, includeTerms);
    if (!includes) return false;
    if (excludeTerms && excludeTerms.length > 0) {
      return !matchesAnyTerm(p, excludeTerms);
    }
    return true;
  });

  return { products: result, filteredCount: products.length - result.length };
}
