/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { devApi } from './server/vite-api.ts'

export default defineConfig(({ mode }) => ({
  // Load all env vars (not only VITE_*) for the dev API only; they are never exposed to the client bundle.
  plugins: [react(), tailwindcss(), devApi(loadEnv(mode, process.cwd(), ''))],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: { port: 4740 },
  preview: { port: 4740 },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'charts', test: /node_modules[\\/](recharts|d3-|victory-vendor|es-toolkit|immer|reselect|@reduxjs|react-redux)/ },
            { name: 'ui', test: /node_modules[\\/](radix-ui|@radix-ui|lucide-react)/ },
          ],
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.ts'] },
}))
