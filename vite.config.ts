import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    proxy: {
      '/api': 'http://localhost:4180',
      '/sitemap.xml': 'http://localhost:4180',
      '/robots.txt': 'http://localhost:4180'
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false
  }
});
