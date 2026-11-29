import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  server: {
    host: '0.0.0.0',
    port: 5197,
    strictPort: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 5197,
    strictPort: true,
  },
});
