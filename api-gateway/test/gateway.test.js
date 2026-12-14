const { createServer } = require('node:http');
const request = require('supertest');
const { createApp } = require('../src/app');
const { issueToken } = require('../src/platform/auth');

const jwtSecret = 'gateway-tests-only-use-separate-random-secrets';
const id = '507f1f77bcf86cd799439011';
const customerToken = issueToken({ id, role: 'customer' }, jwtSecret, '1h');
const adminToken = issueToken({ id, role: 'admin' }, jwtSecret, '1h');
const browserOrigin = 'https://shop.example.test';
const upstreams = {};
const servers = {};
let respond;

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function gateway(overrides = {}) {
  return createApp({
    port: 8080, jwtSecret, logLevel: 'silent', corsOrigins: [browserOrigin],
    upstreams, upstreamTimeoutMs: 1000,
    readinessTimeoutMs: 1000, ...overrides,
  });
}

beforeAll(() => Promise.all(['user', 'product', 'order'].map(async (name) => {
  const server = createServer((req, res) => respond(req, res, `${name}-service`));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers[name] = server;
  upstreams[name] = `http://127.0.0.1:${server.address().port}`;
})));

beforeEach(() => {
  respond = (_req, res, service) => json(res, 200, { status: 'ready', service });
});

afterAll(() => Promise.all(Object.values(servers).map(async (server) => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
})));

test('serves liveness and records request counts, duration and errors', async () => {
  const { app } = gateway();
  const health = await request(app).get('/health').expect(200, { status: 'ok', service: 'api-gateway' });
  expect(health.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/);
  expect(health.headers['x-correlation-id']).toBe(health.headers['x-request-id']);
  await request(app).get('/missing-with-a-unique-path').expect(404);
  const metrics = await request(app).get('/metrics').expect(200);
  expect(metrics.text).toContain('http_requests_total{method="GET",route="/health",status_code="200"} 1');
  expect(metrics.text).toContain('http_request_duration_seconds_bucket');
  expect(metrics.text).toContain('http_errors_total{method="GET",route="unmatched",status_code="404"} 1');
  expect(metrics.text).not.toContain('/missing-with-a-unique-path');
});

test('readiness checks all upstreams, degrades on failure and drains locally', async () => {
  const { app, onDraining } = gateway();
  const checks = [];
  respond = (req, res, service) => { checks.push(req.url); json(res, 200, { status: 'ready', service }); };
  await request(app).get('/ready').expect(200, { status: 'ready', service: 'api-gateway' });
  expect(checks).toEqual(['/ready', '/ready', '/ready']);
  const wrongService = gateway({ upstreams: { ...upstreams, product: upstreams.user } });
  await request(wrongService.app).get('/ready').expect(503);
  respond = (_req, res) => json(res, 503, { status: 'not_ready', private: 'upstream-only' });
  await request(app).get('/ready').expect(503, { status: 'not_ready', service: 'api-gateway' });
  onDraining();
  respond = jest.fn();
  await request(app).get('/ready').expect(503);
  expect(respond).not.toHaveBeenCalled();
  await request(app).get('/health').expect(200);
});

test('routes public and protected requests and propagates both identifiers', async () => {
  const { app } = gateway();
  const seen = [];
  respond = (req, res) => {
    seen.push(req);
    json(res, 200, req.url.startsWith('/api/products') ? { products: [] } : { user: { id } });
  };
  await request(app).get('/api/products?page=2&limit=5').expect(200, { products: [] });
  await request(app).get('/api/users/me')
    .set('Authorization', `Bearer ${customerToken}`)
    .set('X-Request-Id', 'a-request')
    .set('X-Correlation-Id', 'a-correlation')
    .expect('X-Request-Id', 'a-request').expect('X-Correlation-Id', 'a-correlation').expect(200);
  expect(seen[0].url).toBe('/api/products?page=2&limit=5');
  expect(seen[1].url).toBe('/api/users/me');
  expect(seen[1].headers['x-request-id']).toBe('a-request');
  expect(seen[1].headers['x-correlation-id']).toBe('a-correlation');
  expect(seen[1].headers.authorization).toBe(`Bearer ${customerToken}`);
});

test('applies authorization before forwarding and keeps internal routes private', async () => {
  const { app } = gateway();
  respond = jest.fn((_req, res) => json(res, 201, { product: { id } }));
  await request(app).get('/api/orders').expect(401);
  await request(app).get('/api/users/me').set('Authorization', 'Bearer invalid').expect(401);
  await request(app).post('/api/products').set('Authorization', `Bearer ${customerToken}`).send({}).expect(403);
  await request(app).post(`/internal/inventory/${id}/reserve`).send({ quantity: 1 }).expect(404);
  expect(respond).not.toHaveBeenCalled();
  await request(app).post('/api/products').set('Authorization', `Bearer ${adminToken}`).send({}).expect(201);
  expect(respond).toHaveBeenCalledTimes(1);
});

test('supports configured CORS origins and sanitizes malformed JSON', async () => {
  const { app } = gateway();
  await request(app).options('/api/orders').set('Origin', browserOrigin).set('Access-Control-Request-Method', 'POST')
    .expect('Access-Control-Allow-Origin', browserOrigin).expect(204);
  const disallowed = await request(app).get('/health').set('Origin', 'https://other.example.test').expect(200);
  expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
  const bad = await request(app).post('/api/users/login').set('Origin', browserOrigin)
    .type('json').send('{ secret').expect('Access-Control-Allow-Origin', browserOrigin).expect(400);
  expect(bad.body.error.code).toBe('INVALID_JSON');
  expect(bad.text).not.toContain('secret');
});

test('returns 503 for a refused connection and 504 for a slow upstream', async () => {
  const inactive = createServer();
  await new Promise((resolve) => inactive.listen(0, '127.0.0.1', resolve));
  const inactiveOrigin = `http://127.0.0.1:${inactive.address().port}`;
  await new Promise((resolve) => inactive.close(resolve));
  const unavailable = gateway({ upstreams: { ...upstreams, product: inactiveOrigin } });
  const failure = await request(unavailable.app).get('/api/products').expect(503);
  expect(failure.body.error.code).toBe('UPSTREAM_UNAVAILABLE');
  await request(unavailable.app).get('/ready').expect(503);
  respond = () => {};
  const slow = gateway({ upstreamTimeoutMs: 80 });
  const timeout = await request(slow.app).get('/api/products').expect(504);
  expect(timeout.body.error.code).toBe('UPSTREAM_TIMEOUT');
});

test('sanitizes upstream errors while retaining the order outcome code', async () => {
  const { app } = gateway();
  respond = (_req, res) => json(res, 503, { error: { code: 'ORDER_OUTCOME_UNKNOWN', message: 'database details' } });
  const unknown = await request(app).post('/api/orders').set('Authorization', `Bearer ${customerToken}`).send({}).expect(503);
  expect(unknown.body.error.code).toBe('ORDER_OUTCOME_UNKNOWN');
  expect(unknown.text).not.toContain('database details');
  respond = (_req, res) => res.writeHead(200).end('unparseable product response');
  const invalid = await request(app).get('/api/products').expect(502);
  expect(invalid.body.error.code).toBe('UPSTREAM_BAD_RESPONSE');
  expect(invalid.text).not.toContain('unparseable');
});
