const mongoose = require('mongoose');
const pino = require('pino');
const { createOrderApp } = require('./app');
const { createOrderRepository, Order } = require('./model');
const { createProductClient } = require('./product-client');
const { readConfig } = require('./config');
const { loadEnv } = require('./platform/config');
const { openMongo, mongoReady } = require('./platform/mongo');
const { startServer } = require('./platform/server');

async function start() {
  loadEnv();
  const config = readConfig();
  const productClient = createProductClient(config);
  let draining = false;
  const { app, logger } = createOrderApp({
    ...config,
    repository: createOrderRepository(),
    productClient,
    databaseReady: () => mongoReady(mongoose),
    isDraining: () => draining,
  });

  try {
    await openMongo(mongoose, config.mongoUri, 'orders_db');
    await Order.init();
    startServer({
      app,
      logger,
      port: config.port,
      shutdownTimeoutMs: config.shutdownTimeoutMs,
      onDraining: () => { draining = true; },
      onShutdown: () => mongoose.disconnect(),
    });
  } catch {
    logger.error('Order service startup failed');
    await mongoose.disconnect();
    process.exitCode = 1;
  }
}

if (require.main === module) {
  start().catch(() => {
    pino({ base: { service: 'order-service' } }).error('Invalid order service startup configuration');
    process.exitCode = 1;
  });
}

module.exports = { start };
