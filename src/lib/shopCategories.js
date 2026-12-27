// The shop's groups (Aaron, 2026-10-11), by what a customer is looking for rather than by Printful's catalog. Every
// product sold is in exactly one: ShopPage warns in dev if this and STARTER_PRODUCT_IDS disagree.
export const SHOP_CATEGORIES = [
  { key: 'tees', label: 'Tees & tanks', ids: [257, 261, 276] },
  { key: 'hoodies', label: 'Hoodies & jackets', ids: [320, 388, 717, 801, 615, 390] },
  { key: 'bottoms', label: 'Bottoms', ids: [693, 784, 604] },
  { key: 'accessories', label: 'Accessories', ids: [654, 458, 630, 420, 274, 744, 83, 798] }
];

// The active category from a URL's search string (`?type=bottoms`), or null for All. An
// unknown value reads as All rather than an empty shop, so an old or mistyped link still works.
export function shopCategoryFromSearch(search) {
  const type = new URLSearchParams(search).get('type');
  return SHOP_CATEGORIES.find(c => c.key === type) || null;
}
