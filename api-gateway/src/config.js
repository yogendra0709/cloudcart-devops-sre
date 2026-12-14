const { readInt, readSecret, readRequired, readOrigin, readLogLevel } = require('./platform/config');

function getConfig(env = process.env) {
  const corsOrigins = readRequired(env, 'CORS_ORIGINS').split(',').map((origin) => (
    readOrigin({ CORS_ORIGINS: origin }, 'CORS_ORIGINS')
  ));
  return {
    port: readInt(env, 'PORT', { defaultValue: 8080, min: 1, max: 65535 }),
    jwtSecret: readSecret(env, 'JWT_SECRET'),
    upstreams: {
      user: readOrigin(env, 'USER_SERVICE_URL'),
      product: readOrigin(env, 'PRODUCT_SERVICE_URL'),
      order: readOrigin(env, 'ORDER_SERVICE_URL'),
    },
    corsOrigins,
    upstreamTimeoutMs: readInt(env, 'UPSTREAM_TIMEOUT_MS', { defaultValue: 8000, min: 50, max: 60000 }),
    readinessTimeoutMs: readInt(env, 'READINESS_TIMEOUT_MS', { defaultValue: 2000, min: 50, max: 10000 }),
    shutdownTimeoutMs: readInt(env, 'SHUTDOWN_TIMEOUT_MS', { defaultValue: 10000, min: 100, max: 120000 }),
    logLevel: readLogLevel(env),
  };
}

module.exports = { getConfig };
