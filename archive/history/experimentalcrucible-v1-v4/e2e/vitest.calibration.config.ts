/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig } from 'vite'

// Separate config so the live AI calibration test never runs with `npm test`.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, '../src') } },
  test: { environment: 'node', include: ['e2e/ai-calibration.test.ts'], root: path.resolve(import.meta.dirname, '..') },
})
