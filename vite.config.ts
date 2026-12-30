import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative URLs, so the same build works at a domain root and under /gunswap/.
  base: './',
  plugins: [react()],
  // Classic workers also run in sandboxed frames, where module workers are refused.
  worker: { format: 'iife' },
  test: { include: ['test/**/*.test.ts'] },
});
