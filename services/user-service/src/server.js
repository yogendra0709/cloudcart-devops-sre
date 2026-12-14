const mongoose = require('mongoose');
const pino = require('pino');
const { createApp } = require('./app');
const { loadEnv, readInt, readLogLevel, readRequired, readSecret } = require('./platform/config');
const { mongoReady, openMongo } = require('./platform/mongo');
const { startServer } = require('./platform/server');
const { User } = require('./user');

async function main() {
  loadEnv();
  const env = process.env;
  const logLevel = readLogLevel(env);
  const port = readInt(env, 'PORT', { defaultValue: 4001, min: 1, max: 65535 });
  const shutdownTimeoutMs = readInt(env, 'SHUTDOWN_TIMEOUT_MS', { defaultValue: 10000, min: 100, max: 120000 });
  const jwtSecret = readSecret(env, 'JWT_SECRET');
  const jwtExpiresIn = env.JWT_EXPIRES_IN ?? '1h';
  if (!/^[1-9]\d{0,3}[smhd]$/.test(jwtExpiresIn)) {
    throw new Error('JWT_EXPIRES_IN must be a positive duration such as 1h.');
  }

  let draining = false;
  const { app, logger } = createApp({
    jwtSecret, jwtExpiresIn, logLevel,
    checkReady: async () => !draining && mongoReady(mongoose),
  });

  await openMongo(mongoose, readRequired(env, 'MONGODB_URI'), 'users_db');
  await User.init();
  return startServer({
    app, logger, port, shutdownTimeoutMs,
    onDraining: () => { draining = true; },
    onShutdown: () => mongoose.disconnect(),
  });
}

main().catch(async () => {
  pino({ base: { service: 'user-service' } }).fatal('Could not start user-service. Check configuration and MongoDB availability.');
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
