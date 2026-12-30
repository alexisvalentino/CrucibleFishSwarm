import { startServer } from './server/index.js'

const server = startServer()

function shutdown() {
  try {
    server.close(() => {
      process.exit(0)
    })
    setTimeout(() => process.exit(0), 2500).unref()
  } catch {
    process.exit(0)
  }
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
