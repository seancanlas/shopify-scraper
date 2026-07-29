import { describe, it, expect } from 'vitest';
import { filterProducts } from '../src/filter.js';
import type { ShopifyProduct } from '../src/types.js';

function makeProduct(overrides: Partial<ShopifyProduct> = {}): ShopifyProduct {
  return {
    id: 1,
    title: 'Test Product',
    body_html: '<p>A great test product for testing</p>',
    product_type: 'T-Shirt',
    tags: ['apparel', 'cotton'],
    variants: [],
    images: [],
    handle: 'test-product',
    ...overrides,
  };
}

describe('filterProducts', () => {
  it('returns all products when no terms are provided', () => {
    const products = [makeProduct(), makeProduct({ title: 'Another Product' })];
    const result = filterProducts(products, undefined, undefined);
    expect(result.products).toHaveLength(2);
    expect(result.filteredCount).toBe(0);
  });

  it('includes products matching any include term in title', () => {
    const products = [
      makeProduct({ title: 'Red T-Shirt' }),
      makeProduct({ title: 'Blue Jeans', product_type: 'Clothing' }),
    ];
    const result = filterProducts(products, ['t-shirt'], undefined);
    expect(result.products).toHaveLength(1);
    expect(result.products[0]!.title).toBe('Red T-Shirt');
    expect(result.filteredCount).toBe(1);
  });

  it('includes products matching include term in description', () => {
    const products = [
      makeProduct({ title: 'Item A', body_html: '<p>Amazing cotton shirt</p>' }),
      makeProduct({ title: 'Item B', body_html: '<p>Metal parts</p>', product_type: 'Hardware', tags: [] }),
    ];
    const result = filterProducts(products, ['cotton'], undefined);
    expect(result.products).toHaveLength(1);
    expect(result.filteredCount).toBe(1);
  });

  it('includes products matching include term in product_type', () => {
    const products = [
      makeProduct({ title: 'Product A', product_type: 'Accessory' }),
      makeProduct({ title: 'Product B', product_type: 'Print' }),
    ];
    const result = filterProducts(products, ['accessory'], undefined);
    expect(result.products).toHaveLength(1);
    expect(result.filteredCount).toBe(1);
  });

  it('includes products matching include term in tags', () => {
    const products = [
      makeProduct({ title: 'Product A', tags: ['apparel', 'summer'] }),
      makeProduct({ title: 'Product B', tags: ['electronics'] }),
    ];
    const result = filterProducts(products, ['summer'], undefined);
    expect(result.products).toHaveLength(1);
    expect(result.filteredCount).toBe(1);
  });

  it('excludes products matching any exclude term', () => {
    const products = [
      makeProduct({ title: 'T-Shirt' }),
      makeProduct({ title: 'Hockey Jersey' }),
    ];
    const result = filterProducts(products, undefined, ['hockey']);
    expect(result.products).toHaveLength(1);
    expect(result.products[0]!.title).toBe('T-Shirt');
  });

  it('applies both include and exclude terms', () => {
    const products = [
      makeProduct({ title: 'Red T-Shirt' }),
      makeProduct({ title: 'Blue T-Shirt' }),
      makeProduct({ title: 'Red Hockey Jersey' }),
    ];
    const result = filterProducts(products, ['t-shirt'], ['hockey']);
    expect(result.products).toHaveLength(2);
    expect(result.filteredCount).toBe(1);
  });

  it('is case-insensitive in matching', () => {
    const products = [makeProduct({ title: 'ONE PIECE SHIRT' })];
    const result = filterProducts(products, ['one piece'], undefined);
    expect(result.products).toHaveLength(1);
  });

  it('handles empty product arrays', () => {
    const result = filterProducts([], ['term'], undefined);
    expect(result.products).toHaveLength(0);
    expect(result.filteredCount).toBe(0);
  });

  it('handles HTML in body_html when matching', () => {
    const products = [
      makeProduct({ body_html: '<p>Limited Edition <strong>Foil</strong> variant</p>' }),
      makeProduct({ body_html: '<p>Standard product</p>' }),
    ];
    const result = filterProducts(products, ['foil'], undefined);
    expect(result.products).toHaveLength(1);
  });

  it('handles string tags (not array) correctly', () => {
    const products = [
      makeProduct({ title: 'Product A', tags: 'apparel, summer, sale' }),
      makeProduct({ title: 'Product B', tags: 'electronics' }),
    ];
    const result = filterProducts(products, ['summer'], undefined);
    expect(result.products).toHaveLength(1);
  });

  it('returns filteredCount of 0 when nothing is filtered', () => {
    const products = [makeProduct({ title: 'T-Shirt' })];
    const result = filterProducts(products, undefined, ['nonexistent']);
    expect(result.products).toHaveLength(1);
    expect(result.filteredCount).toBe(0);
  });
});
