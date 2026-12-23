import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';

const target = process.env.VITE_GATEWAY_URL || 'http://127.0.0.1:8080';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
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
});
