import { configDefaults, defineConfig } from 'vitest/config';

// tests/api needs a built sync server, so it has its own config: `npm run test:api`.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'tests/api/**'] },
});
