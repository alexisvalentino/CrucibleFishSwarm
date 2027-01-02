// Command-line bridge to the running SimulateCrucible server, so the Harness agent (or you) can call its tools
// from a shell. It reads the port and token from <data>/connection.json, which the app writes on start.
//
//   node scripts/sc.mjs tools                      list tool names
//   node scripts/sc.mjs <tool> <file.json>         call a tool with arguments from a JSON file
//   node scripts/sc.mjs <tool> -                   call a tool with arguments from stdin
//   node scripts/sc.mjs <tool>                     call a tool with no arguments
//   node scripts/sc.mjs say - [--new] [--run <id>]  post chat messages to the window; plain text on stdin, no JSON:
//                                                    ## user
//                                                    what the user said
//                                                    ## agent
//                                                    what the agent replied
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

// Anchored to this project, not the shell's current folder, so it can never read another project's data.
const dataDir = process.env.SIMULATECRUCIBLE_DATA ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data')
const connFile = path.join(dataDir, 'connection.json')
if (!fs.existsSync(connFile)) {
  console.error(`No ${connFile}. Start the app first (npm run electron, or npm run mcp), or set SIMULATECRUCIBLE_DATA.`)
  process.exit(2)
}
const conn = JSON.parse(fs.readFileSync(connFile, 'utf8'))
const argv = process.argv.slice(2)
const startNew = argv.includes('--new')
let runId
const positional = []
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--run') runId = argv[++i]
  else if (argv[i] !== '--new' && argv[i] !== '--quiet') positional.push(argv[i])
}
const [tool, src] = positional
if (!tool) { console.error('usage: node scripts/sc.mjs <tools|tool-name> [file.json|-]'); process.exit(2) }

let args = {}
if (tool === 'say' && src === '-') {
  // Plain-text blocks, so quotes and line breaks in the chat never need escaping.
  const raw = fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (raw.trimStart().startsWith('{')) args = JSON.parse(raw)
  else {
    const messages = []
    for (const block of raw.split(/^## (user|agent)[ \t]*$/m).slice(1).reduce((acc, v, i, a) => (i % 2 === 0 ? [...acc, [v, a[i + 1]]] : acc), [])) {
      const text = block[1].trim()
      if (text) messages.push({ role: block[0], text })
    }
    if (!messages.length) { console.error('say: no messages. Start each with a line "## user" or "## agent".'); process.exit(2) }
    args = { messages, ...(startNew ? { startNew: true } : {}), ...(runId ? { runId } : {}) }
  }
}
else if (src === '-') args = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
else if (src) args = JSON.parse(fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, ''))

const client = new Client({ name: 'sc-cli', version: '0.1.0' })
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(conn.mcpUrl), { requestInit: { headers: { Authorization: `Bearer ${conn.token}` } } }))
} catch (e) {
  console.error(`Cannot reach ${conn.mcpUrl}. Is the app running? (${e.message})`)
  process.exit(3)
}
try {
  if (tool === 'tools') {
    for (const t of (await client.listTools()).tools) console.log(`${t.name}: ${(t.description ?? '').split('. ')[0]}`)
  } else {
    const r = await client.callTool({ name: tool, arguments: args })
    for (const c of r.content) if (c.type === 'text') console.log(c.text)
    if (r.isError) process.exitCode = 1
  }
} finally {
  await client.close()
}
