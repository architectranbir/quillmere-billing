import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 900 },
  server: { proxy: Object.fromEntries(['/api', '/auth', '/assistant'].map((p) => [p, 'http://localhost:5080'])) },
});
