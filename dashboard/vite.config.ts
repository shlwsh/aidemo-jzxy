import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';

export default defineConfig(({ mode }) => {
  const rootDir = path.resolve(__dirname, '..');
  const env = loadEnv(mode, rootDir, '');
  const host = env.DASHBOARD_HOST || '0.0.0.0';
  const port = Number(env.DASHBOARD_PORT || 5173);
  const target = env.VITE_GATEWAY_URL || `http://127.0.0.1:${env.PORT || 8080}`;

  return {
    envDir: rootDir,
    plugins: [vue()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port,
      host,
      proxy: {
        '/gatewayApi': {
          target,
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/gatewayApi/, ''),
        },
        '/health': {
          target,
          changeOrigin: true,
        },
        '/metrics': {
          target,
          changeOrigin: true,
        },
      },
    },
    preview: {
      port,
      host,
    },
  };
});
