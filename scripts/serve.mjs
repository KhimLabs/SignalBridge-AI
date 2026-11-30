import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'

const root = new URL(process.argv.includes('--dev') ? '../.dev-dist/' : '../dist/', import.meta.url)
const allowed = new Set(await readdir(root))
const types = { html: 'text/html', css: 'text/css', svg: 'image/svg+xml', js: 'text/javascript' }
const port = Number(process.env.SIGNALBRIDGE_PORT || 5173)
createServer(async (req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
  const file = pathname === '/' ? 'index.html' : pathname.slice(1)
  const type = types[file.split('.').pop()]
  if (!allowed.has(file) || !type) {
    res.writeHead(404).end('Not found')
    return
  }
  try {
    const bytes = await readFile(new URL(encodeURIComponent(file), root))
    res.writeHead(200, {
      'Content-Type': type + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(bytes)
  } catch {
    res.writeHead(500).end('Could not read the app file')
  }
}).listen(port, '127.0.0.1', () => console.log('SignalBridge AI at http://127.0.0.1:' + port))
