const { randomBytes } = require('node:crypto');
const { authenticate, requireAdmin } = require('./platform/auth');
const { createHttpApp, HttpError } = require('./platform/http');
const { statuses } = require('./model');

const objectIdPattern = /^[a-f\d]{24}$/i;
const predecessor = { processing: 'placed', shipped: 'processing', delivered: 'shipped' };

function readItems(body) {
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 20) {
    throw new HttpError(400, 'INVALID_ORDER_ITEMS', 'Provide between 1 and 20 order items.');
  }

  const productIds = new Set();
  return body.items.map(line => {
    if (typeof line?.productId !== 'string' || !objectIdPattern.test(line.productId) ||
        !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 100) {
      throw new HttpError(400, 'INVALID_ORDER_ITEMS', 'Each item needs a product ID and a whole quantity from 1 to 100.');
    }
    const productId = line.productId.toLowerCase();
    if (productIds.has(productId)) {
      throw new HttpError(400, 'DUPLICATE_PRODUCT', 'List each product once per order.');
    }
    productIds.add(productId);
    return { productId, quantity: line.quantity };
  });
}

function pagination(value, fallback, max) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) {
    throw new HttpError(400, 'INVALID_PAGINATION', 'Page and limit must be positive integers within the allowed range.');
  }
  return Number(value);
}

function readId(id) {
  if (!objectIdPattern.test(id)) throw new HttpError(400, 'INVALID_ORDER_ID', 'The order ID is invalid.');
  return id;
}

function serializeOrder(order) {
  return {
    id: String(order._id),
    items: order.items.map(item => ({
      productId: String(item.productId),
      name: item.name,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
    })),
    totalCents: order.totalCents,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

async function releaseReservations({ productClient, req, orderId, items }) {
  await Promise.all(items.map(async item => {
    try {
      await productClient.release(item, req.ids);
    } catch {
      req.log.error({ orderId, productId: item.productId }, 'Inventory release outcome is unknown');
    }
  }));
}

async function placeOrder({ repository, productClient, req, databaseReady }) {
  const lines = readItems(req.body);
  if (!await databaseReady()) {
    throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'The order database is unavailable.');
  }
  const orderId = randomBytes(12).toString('hex');
  const outcomes = await Promise.allSettled(lines.map(line => productClient.reserve(line, req.ids)));
  const items = [];
  let failure;
  outcomes.forEach((outcome, index) => {
    if (outcome.status === 'fulfilled') {
      items.push(outcome.value);
      return;
    }
    failure ??= outcome.reason;
    const { code } = outcome.reason;
    if (code !== 'INVALID_PRODUCT' && code !== 'INSUFFICIENT_INVENTORY') {
      failure = outcome.reason;
      req.log.warn({ orderId, productId: lines[index].productId, code }, 'Inventory reservation outcome is unknown');
    }
  });

  if (failure) {
    await releaseReservations({ productClient, req, orderId, items });
    throw failure;
  }

  const totalCents = items.reduce((total, item) => total + item.quantity * item.unitPriceCents, 0);
  try {
    return await repository.create({ _id: orderId, userId: req.auth.userId, items, totalCents, status: 'placed' });
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError' || error.code === 121) {
      await releaseReservations({ productClient, req, orderId, items });
      throw error;
    }
    req.log.error({ orderId }, 'Order persistence outcome is unknown; stock remains reserved');
    throw new HttpError(503, 'ORDER_OUTCOME_UNKNOWN', 'The order could not be confirmed. Check your order history before submitting again.');
  }
}

function createOrderApp({ repository, productClient, jwtSecret, logLevel, logger, databaseReady, isDraining = () => false }) {
  const { app, logger: appLogger, finish } = createHttpApp({
    service: 'order-service',
    logLevel,
    logger,
    async checkReady(ids) {
      if (isDraining()) return false;
      const [database, product] = await Promise.all([databaseReady(), productClient.isReady(ids)]);
      return database && product;
    },
  });
  app.use('/api/orders', authenticate(jwtSecret), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.post('/api/orders', async (req, res) => {
    const order = serializeOrder(await placeOrder({ repository, productClient, req, databaseReady }));
    return res.location(`/api/orders/${order.id}`).status(201).json({ order });
  });

  app.get('/api/orders', async (req, res) => {
    const page = pagination(req.query.page, 1, 100000);
    const limit = pagination(req.query.limit, 20, 100);
    const { orders, total } = await repository.list(req.auth.userId, page, limit);
    return res.json({ orders: orders.map(serializeOrder), page, limit, total });
  });

  app.get('/api/orders/:id', async (req, res) => {
    const id = readId(req.params.id);
    const userId = req.auth.role === 'admin' ? undefined : req.auth.userId;
    const order = await repository.get(id, userId);
    if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'The order does not exist.');
    return res.json({ order: serializeOrder(order) });
  });

  app.patch('/api/orders/:id/status', requireAdmin, async (req, res) => {
    const id = readId(req.params.id);
    const status = req.body?.status;
    if (!statuses.includes(status)) {
      throw new HttpError(400, 'INVALID_ORDER_STATUS', 'Provide a valid order status.');
    }
    const order = predecessor[status] && await repository.transition(id, predecessor[status], status);
    if (order) return res.json({ order: serializeOrder(order) });
    if (!await repository.get(id)) throw new HttpError(404, 'ORDER_NOT_FOUND', 'The order does not exist.');
    throw new HttpError(409, 'INVALID_STATUS_TRANSITION', 'The order cannot move to that status from its current status.');
  });

  finish();
  return { app, logger: appLogger };
}

module.exports = { createOrderApp };
