import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'FRONTEND_');
  const port = Number(env.FRONTEND_PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('FRONTEND_PORT must be an integer between 1 and 65535');
  }

  const listener = { host: '0.0.0.0', port, strictPort: true };
  return { plugins: [react()], server: listener, preview: listener };
});
