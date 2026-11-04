import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['{app,core,modules,tests}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '.next/**', 'tests/e2e/**'],
  },
  resolve: {
    alias: { '@': resolve(__dirname, '.') },
  },
})
