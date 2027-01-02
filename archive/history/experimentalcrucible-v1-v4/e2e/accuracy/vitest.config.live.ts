/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig } from 'vite'

// Live accuracy test: real OpenAI calls through the dev server (`npm run dev`).
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, '../../src') } },
  test: { environment: 'node', include: ['e2e/accuracy/live-modes.test.ts'], root: path.resolve(import.meta.dirname, '../..'), testTimeout: 2_400_000, env: { E2E_LIVE: '1' } },
})
