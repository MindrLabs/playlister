import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      'templates',
      'editor',
      {
        test: {
          name: 'scripts',
          environment: 'node',
          include: ['scripts/**/*.test.ts'],
        },
      },
    ],
  },
})
