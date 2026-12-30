import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative URLs, so the same build works at a domain root and under /gunswap/.
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  test: { include: ['test/**/*.test.ts'] },
});
