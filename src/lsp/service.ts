import { createServer } from 'node:http'
import { documentFor } from './paths.ts'
import { definition, shutdown } from './server.ts'

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT)
const token = process.env.OPENCHAMBER_SERVICE_TOKEN
if (!token || !Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Open this service through OpenChamber.')

const http = createServer({ requestTimeout: 20_000, headersTimeout: 10_000 }, async (req, res) => {
  res.setHeader('content-type', 'application/json')
  res.setHeader('cache-control', 'no-store')
  function send(status: number, payload: unknown = {}) {
    res.writeHead(status)
    res.end(JSON.stringify(payload))
  }
  if (req.headers.authorization !== 'Bearer ' + token) return send(401)
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true })
  if (req.method !== 'POST' || req.url !== '/definition') return send(404)
  try {
    const chunks: Buffer[] = []
    let total = 0
    for await (const part of req) {
      total += part.length
      if (total > 10_000_000) return send(413)
      chunks.push(part)
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const doc = await documentFor(input)
    if (!doc) return send(400, { status: 'invalid', locations: [] })
    const result = await definition(doc)
    send(200, result)
  } catch {
    // Do not echo paths, server diagnostics or the user's source code.
    send(400, { status: 'invalid', locations: [] })
  }
})
http.listen(port, '127.0.0.1')
async function stop() {
  http.close()
  await shutdown()
  http.closeAllConnections()
}
process.once('SIGINT', () => void stop())
process.once('SIGTERM', () => void stop())
