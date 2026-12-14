const mongoose = require('mongoose');
const pino = require('pino');
const { createApp } = require('./app');
const { loadEnv, readInt, readLogLevel, readRequired, readSecret } = require('./platform/config');
const { mongoReady, openMongo } = require('./platform/mongo');
const { startServer } = require('./platform/server');
const { Product } = require('./product');

async function main() {
  loadEnv();
  const env = process.env;
  const logLevel = readLogLevel(env);
  const port = readInt(env, 'PORT', { defaultValue: 4002, min: 1, max: 65535 });
  const shutdownTimeoutMs = readInt(env, 'SHUTDOWN_TIMEOUT_MS', { defaultValue: 10000, min: 100, max: 120000 });

  let draining = false;
  const { app, logger } = createApp({
    jwtSecret: readSecret(env, 'JWT_SECRET'),
    internalApiToken: readSecret(env, 'INTERNAL_API_TOKEN'),
    logLevel,
    checkReady: async () => !draining && mongoReady(mongoose),
  });

  await openMongo(mongoose, readRequired(env, 'MONGODB_URI'), 'products_db');
  await Product.init();
  return startServer({
    app, logger, port, shutdownTimeoutMs,
    onDraining: () => { draining = true; },
    onShutdown: () => mongoose.disconnect(),
  });
}

main().catch(async () => {
  pino({ base: { service: 'product-service' } }).fatal('Could not start product-service. Check configuration and MongoDB availability.');
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
