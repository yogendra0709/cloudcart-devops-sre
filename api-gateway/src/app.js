const cors = require('cors');
const { createHttpApp, HttpError } = require('./platform/http');
const { authenticate, requireAdmin } = require('./platform/auth');
const { fetchJson } = require('./platform/fetch');

const serviceNames = { user: 'user-service', product: 'product-service', order: 'order-service' };

const safeServiceErrors = {
  DATABASE_UNAVAILABLE: [503, 'The database is temporarily unavailable.'],
  DUPLICATE_PRODUCT: [400, 'List each product once per order.'],
  EMAIL_IN_USE: [409, 'An account already uses that email address.'],
  FORBIDDEN: [403, 'Administrator access is required.'],
  INSUFFICIENT_INVENTORY: [409, 'One or more items do not have enough stock.'],
  INVALID_ORDER_STATUS: [400, 'The order status is invalid.'],
  INVALID_ORDER_ITEMS: [400, 'Provide 1 to 20 distinct products with a whole quantity from 1 to 100 each.'],
  INVALID_CREDENTIALS: [401, 'The email or password is incorrect.'],
  INVALID_PRODUCT: [400, 'One or more products are unavailable.'],
  INVALID_STATUS_TRANSITION: [409, 'The order can only advance to the next status.'],
  ORDER_NOT_FOUND: [404, 'The order was not found.'],
  ORDER_OUTCOME_UNKNOWN: [503, 'The order could not be confirmed. Check your order history before submitting again.'],
  PRODUCT_NOT_FOUND: [404, 'The product was not found.'],
  PRODUCT_SERVICE_BAD_RESPONSE: [502, 'The product service returned an invalid response.'],
  PRODUCT_SERVICE_TIMEOUT: [504, 'The product service did not respond in time.'],
  PRODUCT_SERVICE_UNAVAILABLE: [503, 'The product service is temporarily unavailable.'],
  UNAUTHENTICATED: [401, 'A valid access token is required.'],
  USER_NOT_FOUND: [404, 'The user was not found.'],
};

const safeStatusErrors = {
  400: ['INVALID_INPUT', 'Check the submitted information and try again.'],
  401: ['UNAUTHENTICATED', 'Authentication failed.'],
  403: ['FORBIDDEN', 'You do not have access to this operation.'],
  404: ['NOT_FOUND', 'The requested resource was not found.'],
  409: ['CONFLICT', 'The request conflicts with the current state of the resource.'],
  413: ['BODY_TOO_LARGE', 'The request body is too large.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'The request media type or encoding is unsupported.'],
  422: ['INVALID_INPUT', 'Check the submitted information and try again.'],
  429: ['TOO_MANY_REQUESTS', 'Too many requests were sent. Try again later.'],
  503: ['UPSTREAM_UNAVAILABLE', 'A required service is temporarily unavailable.'],
  504: ['UPSTREAM_TIMEOUT', 'A required service did not respond in time.'],
};

function upstreamError(status, body) {
  const code = body?.error?.code;
  if (typeof code === 'string' && Object.hasOwn(safeServiceErrors, code) && safeServiceErrors[code][0] === status) {
    return new HttpError(status, code, safeServiceErrors[code][1]);
  }
  if (Object.hasOwn(safeStatusErrors, status)) return new HttpError(status, ...safeStatusErrors[status]);
  return new HttpError(502, 'UPSTREAM_BAD_RESPONSE', 'A required service returned an unexpected response.');
}

function createApp(config, { logger } = {}) {
  let draining = false;
  const { app, finish, logger: appLogger } = createHttpApp({
    service: 'api-gateway', logLevel: config.logLevel, logger,
    middleware: cors({
      origin: config.corsOrigins,
      methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id', 'X-Correlation-Id'],
      exposedHeaders: ['X-Request-Id', 'X-Correlation-Id'],
      maxAge: 600,
    }),
    checkReady: async (ids) => {
      if (draining) return false;
      const checks = await Promise.allSettled(Object.entries(serviceNames).map(async ([key, service]) => {
        const { status, body } = await fetchJson(new URL('/ready', config.upstreams[key]), { timeoutMs: config.readinessTimeoutMs, ids });
        return status === 200 && body?.status === 'ready' && body.service === service;
      }));
      return checks.every((check) => check.status === 'fulfilled' && check.value);
    },
  });
  const signedIn = authenticate(config.jwtSecret);

  function route(method, path, service, expectedStatus, ...guards) {
    app[method](path, ...guards, async (req, res) => {
      if (service !== 'product' || guards.length) res.set('Cache-Control', 'no-store');
      const { id } = req.params;
      if (id && !/^[a-f0-9]{24}$/i.test(id)) {
        throw new HttpError(400, 'INVALID_INPUT', 'The resource ID is invalid.');
      }
      const url = new URL(id ? path.replace(':id', id) : path, config.upstreams[service]);
      const queryStart = req.originalUrl.indexOf('?');
      if (queryStart !== -1) url.search = req.originalUrl.slice(queryStart + 1);
      const headers = {};
      if (guards.length) headers.authorization = req.get('authorization');
      let result;
      try {
        result = await fetchJson(url, {
          timeoutMs: config.upstreamTimeoutMs, method: method.toUpperCase(), headers, ids: req.ids,
          body: ['post', 'patch'].includes(method) ? req.body : undefined,
        });
      } catch (error) {
        req.log.warn({ upstream: service, failure: error.kind }, 'Upstream request failed');
        if (error.kind === 'timeout') throw upstreamError(504);
        if (error.kind === 'unavailable') throw upstreamError(503);
        throw upstreamError(502);
      }
      if (result.status !== expectedStatus) throw upstreamError(result.status, result.body);
      if (expectedStatus === 204) return res.status(204).end();
      if (!result.body || typeof result.body !== 'object' || Array.isArray(result.body)) throw upstreamError(502);
      res.status(expectedStatus).json(result.body);
    });
  }

  route('post', '/api/users/register', 'user', 201);
  route('post', '/api/users/login', 'user', 200);
  route('get', '/api/users/me', 'user', 200, signedIn);

  route('get', '/api/products', 'product', 200);
  route('get', '/api/products/:id', 'product', 200);
  route('post', '/api/products', 'product', 201, signedIn, requireAdmin);
  route('patch', '/api/products/:id', 'product', 200, signedIn, requireAdmin);
  route('delete', '/api/products/:id', 'product', 204, signedIn, requireAdmin);

  route('post', '/api/orders', 'order', 201, signedIn);
  route('get', '/api/orders', 'order', 200, signedIn);
  route('get', '/api/orders/:id', 'order', 200, signedIn);
  route('patch', '/api/orders/:id/status', 'order', 200, signedIn, requireAdmin);

  finish();
  return { app, logger: appLogger, onDraining: () => { draining = true; } };
}

module.exports = { createApp };
