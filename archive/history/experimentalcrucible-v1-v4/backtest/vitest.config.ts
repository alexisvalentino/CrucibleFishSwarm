/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig } from 'vite'

// Separate config so the backtest never runs with `npm test`.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, '../src') } },
  test: { environment: 'node', include: ['backtest/**/*.test.ts'], root: path.resolve(import.meta.dirname, '..'), testTimeout: 120_000 },
})
