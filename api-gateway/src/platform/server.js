function startServer({ app, logger, port, shutdownTimeoutMs, onShutdown = async () => {}, onDraining = () => {} }) {
  const server = app.listen(port, '0.0.0.0', () => logger.info({ port }, 'HTTP server listening'));
  let stopping = false;

  async function shutdown(signal) {
    if (stopping) return;
    stopping = true;
    onDraining();
    logger.info({ signal }, 'Shutdown started');
    const deadline = setTimeout(() => {
      logger.error('Shutdown deadline exceeded');
      server.closeAllConnections();
      process.exit(1);
    }, shutdownTimeoutMs);

    try {
      if (server.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    } catch {
      process.exitCode = 1;
      logger.error('HTTP server could not close cleanly');
    }

    try {
      await onShutdown();
      logger.info('Shutdown completed');
    } catch {
      process.exitCode = 1;
      logger.error('Resource shutdown failed');
    } finally {
      clearTimeout(deadline);
      process.removeListener('SIGTERM', shutdown);
      process.removeListener('SIGINT', shutdown);
    }
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  server.once('error', (error) => {
    process.exitCode = 1;
    logger.error({ code: error.code }, 'HTTP server could not listen');
    void shutdown('listen_error');
  });
  return server;
}

module.exports = { startServer };
