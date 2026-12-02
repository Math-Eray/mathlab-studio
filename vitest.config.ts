import { defineConfig } from 'vitest/config';

// One `npm test` for the repository; the MathLab engine owns its own vitest config.
export default defineConfig({ test: { projects: ['./packages/mathlab/vitest.config.ts'] } });
