/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig } from 'vite'

// Offline accuracy tests: hidden-answer and sanity checks. No network, no AI. Never run by `npm test`.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, '../../src') } },
  test: { environment: 'node', include: ['e2e/accuracy/{hidden-answer,sanity}.test.ts'], root: path.resolve(import.meta.dirname, '../..'), testTimeout: 600_000 },
})
