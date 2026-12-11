import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** Where the dev server forwards /api. Override with API_PROXY_TARGET when the API runs elsewhere. */
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Same-origin requests from the browser, so the API needs no CORS for local development.
    proxy: { '/api': apiTarget },
  },
  test: {
    environment: 'jsdom',
    // Whole-app tests type into many fields. On a busy machine the slowest took 3.5–3.9 s
    // before the redesign and 4.3–5.1 s after, against Vitest's 5 s default.
    testTimeout: 15_000,
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
});
