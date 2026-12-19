import { mergeLivePrices, updateCartPrices, pricesDiffer } from './liveCatalog';
import catalog from './data/catalog.generated.json';

test('live prices preserve build identities, categories, photos and cart quantities', () => {
  const first = Object.values(catalog.productsByCategory).flat()[0];
  const data = JSON.parse(JSON.stringify(catalog));
  const updated = Object.values(data.productsByCategory).flat()[0];
  updated.price = first.price + 10;
  updated.name = 'Must not replace name';
  const live = mergeLivePrices(data);
  expect(Object.values(live.productsByCategory).flat()[0]).toEqual({ ...first, price: first.price + 10 });
  const cart = [{ ...first, quantity: 1.5 }];
  const repriced = updateCartPrices(cart, live);
  expect(repriced).toEqual([{ ...first, price: first.price + 10, quantity: 1.5 }]);
  expect(pricesDiffer(cart, repriced)).toBe(true);
  expect(cart[0].price).toBe(first.price);
});
test('incomplete or invalid live catalog is not silently accepted', () => {
  expect(() => mergeLivePrices({ productsByCategory: {} })).toThrow();
  const data = JSON.parse(JSON.stringify(catalog));
  Object.values(data.productsByCategory).flat()[0].price = -1;
  expect(() => mergeLivePrices(data)).toThrow();
});

test('deleting one product does not block other prices or confuse a move with a deletion', () => {
  const data = JSON.parse(JSON.stringify(catalog));
  const [first, second] = Object.values(data.productsByCategory);
  const removed = first.shift();
  const moved = first.shift();
  second.push(moved);
  const original = moved.price;
  moved.price += 10;
  const live = mergeLivePrices(data);
  const cart = [{ ...removed, quantity: 2 }, { ...moved, price: original, quantity: 1.5 }];
  const updated = updateCartPrices(cart, live);
  expect(updated).toHaveLength(1);
  expect(updated[0]).toMatchObject({ id: moved.id, quantity: 1.5, price: original + 10 });
  expect(pricesDiffer(cart, updated)).toBe(true);
  expect(Object.values(live.productsByCategory).flat().some(p => p.id === removed.id)).toBe(false);
  expect(pricesDiffer([cart[0], updated[0]], updated)).toBe(false);
});
