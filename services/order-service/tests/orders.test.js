const supertest = require('supertest');
const { createOrderApp } = require('../src/app');
const { createProductClient } = require('../src/product-client');
const { issueToken } = require('../src/platform/auth');

const jwtSecret = 'test-jwt-secret-with-at-least-32-characters';
const internalToken = 'test-internal-token-with-at-least-32-characters';
const userId = '111111111111111111111111';
const otherUserId = '222222222222222222222222';
const adminId = '333333333333333333333333';
const productId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const otherProductId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const orderId = 'cccccccccccccccccccccccc';
const date = new Date('2026-01-01T00:00:00Z');

function header(id = userId, role = 'customer') {
  return `Bearer ${issueToken({ _id: id, role }, jwtSecret, '1h')}`;
}

function responseForInventory(url, options) {
  if (url.endsWith('/ready')) return { status: 200, body: { status: 'ready', service: 'product-service' } };
  if (url.endsWith('/release')) return { status: 204, body: null };
  return {
    status: 200,
    body: {
      item: {
        productId: url.split('/').at(-2), name: 'Desk Lamp', unitPriceCents: 2995, quantity: options.body.quantity,
      },
    },
  };
}

function fixture() {
  const existing = {
    _id: orderId,
    userId,
    items: [{ productId, name: 'Desk Lamp', unitPriceCents: 2995, quantity: 1 }],
    totalCents: 2995,
    status: 'placed',
    createdAt: date,
    updatedAt: date,
  };
  const repository = {
    create: jest.fn(async data => ({ ...data, createdAt: date, updatedAt: date })),
    list: jest.fn(async id => id === userId ? { orders: [existing], total: 1 } : { orders: [], total: 0 }),
    get: jest.fn(async (id, owner) => id === orderId && (!owner || owner === userId) ? existing : null),
    transition: jest.fn(async (id, from, to) => {
      if (id !== orderId || existing.status !== from) return null;
      existing.status = to;
      return existing;
    }),
  };
  const send = jest.fn(async (url, options) => responseForInventory(url, options));
  const databaseReady = jest.fn(async () => true);
  const isDraining = jest.fn(() => false);
  const productClient = createProductClient({
    productServiceUrl: 'http://products.test', internalToken, upstreamTimeoutMs: 500, request: send,
  });
  const { app } = createOrderApp({ repository, productClient, jwtSecret, logLevel: 'silent', databaseReady, isDraining });
  return { http: supertest(app), repository, send, databaseReady, isDraining };
}

describe('order service operations', () => {
  test('exposes liveness, dependency readiness and Prometheus metrics', async () => {
    const { http, databaseReady, send } = fixture();
    await http.get('/health').expect(200);
    await http.get('/ready').expect(200);
    expect(databaseReady).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('http://products.test/ready', expect.objectContaining({ timeoutMs: 500 }));
    const metrics = await http.get('/metrics').expect(200);
    expect(metrics.text).toContain('# HELP');
  });

  test('reports database dependency failure without failing liveness', async () => {
    const { http, databaseReady } = fixture();
    databaseReady.mockResolvedValue(false);
    await http.get('/ready').expect(503);
    await http.get('/health').expect(200);
  });

  test('reports product dependency timeout and draining as unready', async () => {
    const { http, send, isDraining } = fixture();
    send.mockRejectedValueOnce(Object.assign(new Error('Private downstream URL'), { kind: 'timeout' }));
    const unavailable = await http.get('/ready').expect(503);
    expect(unavailable.text).not.toContain('Private downstream URL');
    isDraining.mockReturnValue(true);
    await http.get('/ready').expect(503);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('reports the wrong product origin as unready', async () => {
    const { http, send } = fixture();
    send.mockResolvedValueOnce({ status: 200, body: { status: 'ready', service: 'user-service' } });
    await http.get('/ready').expect(503);
  });

  test('requires a login for order creation', async () => {
    const { http, send } = fixture();
    await http.post('/api/orders').send({ items: [{ productId, quantity: 2 }] }).expect(401);
    expect(send).not.toHaveBeenCalled();
  });

  test('does not reserve inventory when the order database is already unavailable', async () => {
    const { http, send, databaseReady } = fixture();
    databaseReady.mockResolvedValue(false);
    const response = await http.post('/api/orders').set('Authorization', header())
      .send({ items: [{ productId, quantity: 1 }] }).expect(503);
    expect(response.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(send).not.toHaveBeenCalled();
  });

  test('places an order using authenticated ownership and authoritative prices', async () => {
    const { http, send, repository } = fixture();
    const response = await http.post('/api/orders')
      .set('Authorization', header())
      .set('x-correlation-id', 'test-correlation')
      .send({ userId: otherUserId, items: [{ productId, quantity: 2, unitPriceCents: 1 }] })
      .expect(201);

    expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ userId, totalCents: 5990 }));
    expect(response.body.order).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{24}$/),
      items: [{ productId, name: 'Desk Lamp', quantity: 2, unitPriceCents: 2995 }],
      totalCents: 5990,
      status: 'placed',
      createdAt: date.toISOString(),
      updatedAt: date.toISOString(),
    });
    expect(response.headers.location).toBe(`/api/orders/${response.body.order.id}`);
    expect(send).toHaveBeenCalledWith(`http://products.test/internal/inventory/${productId}/reserve`, {
      method: 'POST', headers: { 'x-internal-token': internalToken }, body: { quantity: 2 }, timeoutMs: 500,
      ids: { requestId: response.headers['x-request-id'], correlationId: 'test-correlation' },
    });
  });

  test.each([
    [[], 'INVALID_ORDER_ITEMS'],
    [[{ productId, quantity: 0 }], 'INVALID_ORDER_ITEMS'],
    [[{ productId, quantity: 1.2 }], 'INVALID_ORDER_ITEMS'],
    [[{ productId: 'invalid', quantity: 1 }], 'INVALID_ORDER_ITEMS'],
    [[{ productId, quantity: '2' }], 'INVALID_ORDER_ITEMS'],
    [[{ productId, quantity: 101 }], 'INVALID_ORDER_ITEMS'],
    [[{ productId, quantity: 1 }, { productId: productId.toUpperCase(), quantity: 1 }], 'DUPLICATE_PRODUCT'],
  ])('rejects invalid order items %j', async (items, code) => {
    const { http, send } = fixture();
    const response = await http.post('/api/orders').set('Authorization', header()).send({ items }).expect(400);
    expect(response.body.error.code).toBe(code);
    expect(send).not.toHaveBeenCalled();
  });

  test.each([
    [404, 'PRODUCT_NOT_FOUND', 400, 'INVALID_PRODUCT'],
    [409, 'INSUFFICIENT_INVENTORY', 409, 'INSUFFICIENT_INVENTORY'],
  ])('releases confirmed stock reservations after an inventory rejection (%i)', async (downstreamStatus, downstreamCode, status, code) => {
    const { http, send, repository } = fixture();
    send.mockImplementation(async (url, options) => {
      if (url.endsWith(`/${otherProductId}/reserve`)) {
        return { status: downstreamStatus, body: { error: { code: downstreamCode, message: 'internal detail' } } };
      }
      return responseForInventory(url, options);
    });
    const response = await http.post('/api/orders').set('Authorization', header())
      .send({ items: [{ productId, quantity: 2 }, { productId: otherProductId, quantity: 1 }] }).expect(status);
    expect(response.body.error.code).toBe(code);
    expect(response.text).not.toContain('internal detail');
    expect(send).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenLastCalledWith(`http://products.test/internal/inventory/${productId}/release`,
      expect.objectContaining({ body: { quantity: 2 }, ids: expect.any(Object) }));
    expect(repository.create).not.toHaveBeenCalled();
  });

  test.each([
    ['timeout', 504, 'PRODUCT_SERVICE_TIMEOUT'],
    ['unavailable', 503, 'PRODUCT_SERVICE_UNAVAILABLE'],
    ['invalid_response', 502, 'PRODUCT_SERVICE_BAD_RESPONSE'],
  ])('handles %s Product Service requests without exposing dependency details', async (kind, status, code) => {
    const { http, send, repository } = fixture();
    send.mockRejectedValueOnce(Object.assign(new Error('mongodb://user:password@internal'), { kind }));
    const response = await http.post('/api/orders').set('Authorization', header())
      .send({ items: [{ productId, quantity: 1 }] }).expect(status);
    expect(response.body.error.code).toBe(code);
    expect(response.text).not.toContain('password');
    expect(repository.create).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('keeps acknowledged stock for uncertain order inserts', async () => {
    const { http, send, repository } = fixture();
    repository.create.mockRejectedValueOnce(new Error('connection interrupted'));
    const response = await http.post('/api/orders').set('Authorization', header())
      .send({ items: [{ productId, quantity: 2 }] }).expect(503);
    expect(response.body.error.code).toBe('ORDER_OUTCOME_UNKNOWN');
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('releases acknowledged stock when the order was rejected before it could be inserted', async () => {
    const { http, send, repository } = fixture();
    repository.create.mockRejectedValueOnce(Object.assign(new Error('validation failed'), { name: 'ValidationError' }));
    await http.post('/api/orders').set('Authorization', header()).send({ items: [{ productId, quantity: 2 }] }).expect(500);
    expect(send).toHaveBeenLastCalledWith(`http://products.test/internal/inventory/${productId}/release`,
      expect.objectContaining({ body: { quantity: 2 } }));
  });

  test('lists only the authenticated user’s orders and hides other orders on ID lookup', async () => {
    const { http, repository } = fixture();
    const options = '?page=1&limit=3';
    const response = await http.get(`/api/orders${options}`).set('Authorization', header()).expect(200);
    expect(repository.list).toHaveBeenCalledWith(userId, 1, 3);
    expect(response.body).toMatchObject({ orders: [{ id: orderId }], page: 1, limit: 3, total: 1 });
    await http.get(`/api/orders/${orderId}`).set('Authorization', header(otherUserId)).expect(404);
    await http.get(`/api/orders/${orderId}`).set('Authorization', header(adminId, 'admin')).expect(200);
  });

  test('protects status changes and advances only one allowed state at a time', async () => {
    const { http } = fixture();
    const url = `/api/orders/${orderId}/status`;
    const admin = header(adminId, 'admin');
    await http.patch(url).set('Authorization', header()).send({ status: 'processing' }).expect(403);
    await http.patch(url).set('Authorization', admin).send({ status: 'shipped' }).expect(409);
    const response = await http.patch(url).set('Authorization', admin).send({ status: 'processing' }).expect(200);
    expect(response.body.order.status).toBe('processing');
    await http.patch(url).set('Authorization', admin).send({ status: 'processing' }).expect(409);
  });
});
