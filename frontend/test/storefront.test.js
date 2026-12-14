import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, createApiClient } from '../src/api.js';
import { addToCart, cartTotal, MAX_DISTINCT_ITEMS, MAX_ITEM_QUANTITY, orderItems, readCart, setCartQuantity } from '../src/cart.js';

const gateway = 'http://gateway.test:8080';
const product = { id: '0123456789abcdefabcdef01', name: 'Cloud Wireless Headphones', priceCents: 7900, inventory: 2 };

test('the client sends authenticated orders only to the configured gateway', async () => {
  const request = createApiClient(`${gateway}/`, async (url, options) => {
    assert.equal(url, `${gateway}/api/orders`);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer demo-token');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(JSON.parse(options.body), { items: [{ productId: product.id, quantity: 2 }] });
    return Response.json({ order: { id: 'order-1' } }, { status: 201 });
  });

  const result = await request('/api/orders', { method: 'POST', token: 'demo-token', body: { items: [{ productId: product.id, quantity: 2 }] } });
  assert.deepEqual(result, { order: { id: 'order-1' } });
});

test('gateway errors expose the public error code, status and request ID', async () => {
  const request = createApiClient(gateway, async () => Response.json({ error: { code: 'INSUFFICIENT_INVENTORY', message: 'Stock changed.' } }, {
    status: 409,
    headers: { 'x-request-id': 'test-request-id' },
  }));

  await assert.rejects(request('/api/orders'), {
    name: 'ApiError', status: 409, code: 'INSUFFICIENT_INVENTORY', requestId: 'test-request-id', message: 'Stock changed.',
  });
});

test('network checkout failures are explicit and do not send the order again', async () => {
  let sent = 0;
  const request = createApiClient(gateway, async () => {
    sent++;
    throw new TypeError('connection lost');
  });

  await assert.rejects(request('/api/orders', { method: 'POST' }), (error) => error instanceof ApiError && error.code === 'NETWORK_ERROR');
  assert.equal(sent, 1);
});

test('an unreadable successful checkout is an ambiguous result', async () => {
  const request = createApiClient(gateway, async () => new Response('unexpected HTML', { status: 201 }));
  await assert.rejects(request('/api/orders', { method: 'POST' }), { status: 201, code: 'INVALID_RESPONSE' });
});

test('cart calculates a displayed total but submits product IDs and quantities only', () => {
  const cart = addToCart(addToCart([], product), product);
  assert.equal(cartTotal(cart), 15800);
  assert.deepEqual(orderItems(cart), [{ productId: product.id, quantity: 2 }]);
  assert.equal(addToCart(cart, product), cart);
  assert.equal(cartTotal(setCartQuantity(cart, product.id, 1)), 7900);
  assert.equal(setCartQuantity(cart, product.id, MAX_ITEM_QUANTITY + 1), cart);
});

test('the cart enforces the order limits on products and quantities', () => {
  const products = Array.from({ length: MAX_DISTINCT_ITEMS + 1 }, (_, index) => ({ ...product, id: index.toString(16).padStart(24, '0') }));
  const cart = products.reduce(addToCart, []);
  assert.equal(cart.length, MAX_DISTINCT_ITEMS);
  const highStock = { ...product, inventory: MAX_ITEM_QUANTITY + 2 };
  const counts = Array.from({ length: MAX_ITEM_QUANTITY + 1 });
  const oneProductCart = counts.reduce((value) => addToCart(value, highStock), []);
  assert.equal(oneProductCart[0].quantity, MAX_ITEM_QUANTITY);
});

test('stored carts retain valid lines and recover from malformed or unavailable storage', () => {
  assert.deepEqual(readCart({ getItem: () => '{broken data' }), []);
  assert.deepEqual(readCart({ getItem: () => { throw new Error('denied'); } }), []);

  const valid = addToCart([], product)[0];
  const saved = [valid, { ...valid, quantity: 2 }, { ...valid, productId: 'invalid', priceCents: 0 }];
  assert.deepEqual(readCart({ getItem: () => JSON.stringify(saved) }), [{ ...valid, quantity: 2 }]);
});
