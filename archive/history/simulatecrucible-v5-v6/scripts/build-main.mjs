// Bundles the Electron main and preload scripts (and a standalone server) with esbuild.
import { build } from 'esbuild'

const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', sourcemap: false, logLevel: 'info', external: ['electron', 'cheerio', 'pdfjs-dist/*'], loader: { '.json': 'json' } }

await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.cjs' })
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs' })
await build({ ...common, entryPoints: ['electron/standalone.ts'], outfile: 'dist-electron/mcp-standalone.cjs' })
await build({ ...common, entryPoints: ['electron/seed.ts'], outfile: 'dist-electron/seed.cjs' })

