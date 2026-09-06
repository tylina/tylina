import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../packages/wasm-runtime')
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.otf': 'font/otf', '.ttf': 'font/ttf', '.ttc': 'font/collection' }
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1')
    const path = resolve(root, `.${decodeURIComponent(url.pathname)}`)
    const within = relative(root, path)
    if (within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) throw new Error('Outside fixture')
    const bytes = await readFile(path)
    response.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    response.end(bytes)
  } catch {
    response.writeHead(404)
    response.end('Not found')
  }
})
server.listen(4179, '127.0.0.1', () => console.log('WASM checks: http://127.0.0.1:4179/tests/browser.html'))
