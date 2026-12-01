import { defineConfig } from 'vitest/config'

// Unit tests for the app's pure logic (src/lib). No DOM, no backend, no Vue:
// the lib modules under test are written to be importable in Node. Component
// tests would add the vue plugin + jsdom here.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
