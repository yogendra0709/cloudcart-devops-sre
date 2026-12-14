const pino = require('pino');
const { loadEnv } = require('./platform/config');
const { startServer } = require('./platform/server');
const { getConfig } = require('./config');
const { createApp } = require('./app');

function main() {
  loadEnv();
  let config;
  try {
    config = getConfig();
  } catch (error) {
    pino({ name: 'api-gateway' }).error({ reason: error.message }, 'Invalid application configuration');
    process.exitCode = 1;
    return;
  }
  const runtime = createApp(config);
  startServer({ ...runtime, port: config.port, shutdownTimeoutMs: config.shutdownTimeoutMs });
}

if (require.main === module) main();
