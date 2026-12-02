import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// index.html is the game, methods.html the sources page. The dev/*.html harness pages are served by the dev
// server only and stay out of the production build.
export default defineConfig({
  build: {
    target: 'es2022',
    rolldownOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), methods: resolve(import.meta.dirname, 'methods.html') },
      // Libraries change less often than the game, so they get their own cacheable chunks.
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /node_modules\/three\/build\/three\.core/ },
            { name: 'three', test: /node_modules\/three\// },
            { name: 'takram', test: /node_modules\/@takram\// },
            { name: 'vendor', test: /node_modules\// },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    passWithNoTests: true,
    // CPU solver tests run several seconds each; the 5 s default fails them under load.
    testTimeout: 30_000,
  },
})
