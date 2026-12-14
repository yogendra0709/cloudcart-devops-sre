const { readInt, readSecret, readRequired, readOrigin, readLogLevel } = require('./platform/config');

function readConfig(env = process.env) {
  return {
    port: readInt(env, 'PORT', { defaultValue: 4003, min: 1, max: 65535 }),
    mongoUri: readRequired(env, 'MONGODB_URI'),
    jwtSecret: readSecret(env, 'JWT_SECRET'),
    internalToken: readSecret(env, 'INTERNAL_API_TOKEN'),
    productServiceUrl: readOrigin(env, 'PRODUCT_SERVICE_URL'),
    upstreamTimeoutMs: readInt(env, 'UPSTREAM_TIMEOUT_MS', { defaultValue: 2000, min: 50, max: 60000 }),
    logLevel: readLogLevel(env),
    shutdownTimeoutMs: readInt(env, 'SHUTDOWN_TIMEOUT_MS', { defaultValue: 10000, min: 100, max: 120000 }),
  };
}

module.exports = { readConfig };
