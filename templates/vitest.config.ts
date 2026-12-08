import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'templates',
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'plugins/**/*.test.ts'],
  },
})
