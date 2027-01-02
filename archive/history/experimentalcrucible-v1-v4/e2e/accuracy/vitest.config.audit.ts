/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig } from 'vite'

// Live audit check on five ideas: real OpenAI calls through the dev server (`npm run dev`).
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, '../../src') } },
  test: { environment: 'node', include: ['e2e/accuracy/audit-five.test.ts'], root: path.resolve(import.meta.dirname, '../..'), testTimeout: 600_000 },
})
