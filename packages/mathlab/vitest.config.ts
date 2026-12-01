import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { name: 'mathlab', include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 60_000, env: { MATHLAB_TEST: '1' } },
});
