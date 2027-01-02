/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: 'src/ui',
  envDir: false,
  publicDir: path.resolve(import.meta.dirname, 'public'),
  base: './',
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: { outDir: '../../dist-ui', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { port: 5199 },
  test: { root: import.meta.dirname, environment: 'node', include: ['src/**/*.test.ts', 'electron/**/*.test.ts'], testTimeout: 60000 },
})
