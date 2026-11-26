import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Every dev/*.html is a standalone harness page for one module; index.html is the game.
const devDir = resolve(import.meta.dirname, 'dev')
const devPages = Object.fromEntries(
  (existsSync(devDir) ? readdirSync(devDir) : [])
    .filter((f) => f.endsWith('.html'))
    .map((f) => [`dev-${f.replace(/\.html$/, '')}`, resolve(import.meta.dirname, 'dev', f)]),
)

export default defineConfig({
  build: {
    target: 'es2022',
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), methods: resolve(import.meta.dirname, 'methods.html'), ...devPages },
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
