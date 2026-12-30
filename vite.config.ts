import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative URLs, so the same build works at a domain root and under /gunswap/.
  base: './',
  plugins: [react()],
  // Classic workers also run in sandboxed frames, where module workers are refused.
  worker: { format: 'iife' },
  // Some tests go through every example, songs and all, which takes a while on a slow machine.
  test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 },
});
