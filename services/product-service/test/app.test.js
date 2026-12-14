const request = require('supertest');
const { createApp } = require('../src/app');
const { issueToken } = require('../src/platform/auth');

const jwtSecret = 'cloudcart-test-signing-key-at-least-32-characters';
const internalApiToken = 'cloudcart-test-internal-key-at-least-32-characters';
const id = '651000000000000000000001';
const rawProduct = { _id: id, name: 'Desk lamp', description: '', priceCents: 3400, inventory: 3 };
const product = { id, name: 'Desk lamp', description: '', priceCents: 3400, inventory: 3 };
const admin = issueToken({ _id: id, role: 'admin' }, jwtSecret, '1h');
const customer = issueToken({ _id: id, role: 'customer' }, jwtSecret, '1h');
let app;
let productModel;
let checkReady;
let query;

beforeEach(() => {
  query = {
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue([rawProduct]),
  };
  productModel = {
    find: jest.fn().mockReturnValue(query),
    countDocuments: jest.fn().mockResolvedValue(21),
    findById: jest.fn().mockResolvedValue(rawProduct),
    create: jest.fn().mockResolvedValue(rawProduct),
    findByIdAndUpdate: jest.fn().mockResolvedValue({ ...rawProduct, inventory: 10 }),
    deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
    findOneAndUpdate: jest.fn().mockResolvedValue({ ...rawProduct, inventory: 1 }),
    exists: jest.fn().mockResolvedValue({ _id: id }),
    updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
  };
  checkReady = jest.fn().mockResolvedValue(true);
  ({ app } = createApp({ jwtSecret, internalApiToken, productModel, checkReady, logLevel: 'silent' }));
});

test('lists products with pagination and retrieves a product by ID', async () => {
  await request(app).get('/api/products?page=2&limit=20').expect(200, {
    products: [product], page: 2, limit: 20, total: 21,
  });
  expect(query.skip).toHaveBeenCalledWith(20);
  await request(app).get(`/api/products/${id}`).expect(200, { product });
  productModel.findById.mockResolvedValue(null);
  await request(app).get(`/api/products/${id}`).expect(404);
});

test('rejects malformed identifiers, invalid pagination, and invalid product input', async () => {
  await request(app).get('/api/products/invalid').expect(400);
  await request(app).get('/api/products?limit=101').expect(400);
  const result = await request(app).post('/api/products').set('Authorization', `Bearer ${admin}`)
    .send({ name: 'Desk lamp', priceCents: 34.5, inventory: 3 }).expect(400);
  expect(result.body.error.code).toBe('INVALID_INPUT');
  expect(productModel.create).not.toHaveBeenCalled();
});

test('allows only administrators to create, update, and delete products', async () => {
  const attributes = { name: 'Desk lamp', priceCents: 3400, inventory: 3 };
  await request(app).post('/api/products').send(attributes).expect(401);
  await request(app).post('/api/products').set('Authorization', `Bearer ${customer}`).send(attributes).expect(403);
  await request(app).post('/api/products').set('Authorization', `Bearer ${admin}`).send(attributes)
    .expect(201, { product });
  await request(app).patch(`/api/products/${id}`).set('Authorization', `Bearer ${admin}`).send({ inventory: 10 })
    .expect(200, { product: { ...product, inventory: 10 } });
  await request(app).delete(`/api/products/${id}`).set('Authorization', `Bearer ${admin}`).expect(204);
});

test('guards internal endpoints and reserves and releases using atomic updates', async () => {
  const reserve = `/internal/inventory/${id}/reserve`;
  const release = `/internal/inventory/${id}/release`;
  await request(app).post(reserve).send({ quantity: 2 }).expect(401);
  await request(app).post(reserve).set('x-internal-token', internalApiToken).send({ quantity: 2 })
    .expect(200, { item: { productId: id, name: 'Desk lamp', unitPriceCents: 3400, quantity: 2 } });
  expect(productModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
  expect(productModel.findOneAndUpdate).toHaveBeenCalledWith(
    { _id: id, inventory: { $gte: 2 } }, { $inc: { inventory: -2 } }, { returnDocument: 'after' },
  );
  await request(app).post(release).set('x-internal-token', internalApiToken).send({ quantity: 2 }).expect(204);
  expect(productModel.updateOne).toHaveBeenCalledWith({ _id: id }, { $inc: { inventory: 2 } });
});

test('distinguishes unavailable inventory from a missing product', async () => {
  productModel.findOneAndUpdate.mockResolvedValue(null);
  const reserve = `/internal/inventory/${id}/reserve`;
  const unavailable = await request(app).post(reserve).set('x-internal-token', internalApiToken)
    .send({ quantity: 4 }).expect(409);
  expect(unavailable.body.error.code).toBe('INSUFFICIENT_INVENTORY');
  productModel.exists.mockResolvedValue(null);
  await request(app).post(reserve).set('x-internal-token', internalApiToken).send({ quantity: 4 }).expect(404);
});

test('keeps liveness up when MongoDB readiness fails', async () => {
  await request(app).get('/ready').expect(200);
  checkReady.mockRejectedValue(new Error('Database unreachable'));
  const ready = await request(app).get('/ready').expect(503);
  expect(ready.text).not.toContain('Database unreachable');
  await request(app).get('/health').expect(200);
});

test('returns a sanitized service-unavailable response on a MongoDB network error', async () => {
  productModel.findById.mockRejectedValue(Object.assign(new Error('Private database diagnostic'), {
    name: 'MongoNetworkError',
  }));
  const result = await request(app).get(`/api/products/${id}`).expect(503);
  expect(result.body.error.code).toBe('DATABASE_UNAVAILABLE');
  expect(result.text).not.toContain('Private database diagnostic');
});
