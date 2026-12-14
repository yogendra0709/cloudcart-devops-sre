const { randomUUID } = require('node:crypto');
const express = require('express');
const pino = require('pino');
const { Counter, Histogram, Registry, collectDefaultMetrics } = require('prom-client');
const { isMongoUnavailable } = require('./mongo');

const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const httpMethods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function httpError(error) {
  if (error instanceof HttpError) return error;
  if (error.type === 'entity.parse.failed') {
    return new HttpError(400, 'INVALID_JSON', 'The request body must contain valid JSON.');
  }
  if (error.type === 'entity.too.large') {
    return new HttpError(413, 'BODY_TOO_LARGE', 'The request body is too large.');
  }
  if (error.status === 415) {
    return new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'The request media type or encoding is unsupported.');
  }
  if (error instanceof URIError) {
    return new HttpError(400, 'INVALID_PATH', 'The request path is invalid.');
  }
  if (isMongoUnavailable(error)) {
    return new HttpError(503, 'DATABASE_UNAVAILABLE', 'The database is temporarily unavailable.');
  }
  return new HttpError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
}

function createHttpApp({ service, logLevel = 'info', logger = pino({ base: { service }, level: logLevel }), checkReady = async () => true, middleware }) {
  const app = express();
  app.disable('x-powered-by');
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, prefix: 'cloudcart_' });
  const labels = ['method', 'route', 'status_code'];
  const requests = new Counter({ name: 'http_requests_total', help: 'Completed HTTP requests', labelNames: labels, registers: [registry] });
  const duration = new Histogram({
    name: 'http_request_duration_seconds', help: 'HTTP request duration in seconds', labelNames: labels,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10], registers: [registry],
  });
  const errors = new Counter({ name: 'http_errors_total', help: 'HTTP responses with status 400 or higher, including client disconnects', labelNames: labels, registers: [registry] });

  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    const requestId = safeId.test(req.get('x-request-id') || '') ? req.get('x-request-id') : randomUUID();
    const correlationId = safeId.test(req.get('x-correlation-id') || '') ? req.get('x-correlation-id') : requestId;
    req.ids = { requestId, correlationId };
    req.log = logger.child(req.ids);
    res.set({ 'x-request-id': requestId, 'x-correlation-id': correlationId });
    res.once('close', () => {
      const status = res.writableFinished ? res.statusCode : 499;
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      const method = httpMethods.has(req.method) ? req.method : 'OTHER';
      const route = res.locals.metricRoute || (typeof req.route?.path === 'string' ? req.route.path : 'unmatched');
      const values = { method, route, status_code: String(status) };
      requests.inc(values);
      duration.observe(values, seconds);
      if (status >= 400) errors.inc(values);
      const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
      req.log[level]({ method, route, statusCode: status, durationMs: Math.round(seconds * 1000) }, 'HTTP request completed');
    });
    next();
  });

  if (middleware) app.use(middleware);

  app.get('/health', (_req, res) => res.json({ status: 'ok', service }));
  app.get('/ready', async (req, res) => {
    let ready = false;
    try {
      ready = await checkReady(req.ids);
    } catch {
      req.log.warn('Readiness dependency check failed');
    }
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', service });
  });
  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', registry.contentType).send(await registry.metrics());
  });
  app.use(express.json({ limit: '32kb' }));

  function finish() {
    app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'The requested endpoint does not exist.')));
    app.use((error, req, res, next) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const result = httpError(error);
      if (result.status >= 500) req.log.error({ code: result.code }, 'HTTP request failed');
      res.status(result.status).json({ error: { code: result.code, message: result.message }, requestId: req.ids.requestId });
    });
  }

  return { app, logger, finish };
}

module.exports = { createHttpApp, HttpError };
